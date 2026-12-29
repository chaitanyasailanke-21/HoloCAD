import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { matrixOf } from '../core/math3';
import type { Entity, Project } from '../core/model';
import type { ProjectStore } from '../core/store';
import { boundsOfMany, geometryKey, piecesOf, placementOf, worldBounds } from '../geometry/entityGeometry';
import { materialOf } from '../parts/materials';
import type { VisualMode } from '../visual';
import { MaterialLibrary, type Highlight } from './materials';

/** Who is hovering: the mouse and each hand can point at different parts. */
export type HoverSource = 'mouse' | 'left' | 'right';

interface Shape { readonly surface: THREE.BufferGeometry; readonly edges: THREE.BufferGeometry; users: number }
interface View {
  entity: Entity;
  key: string;
  readonly mesh: THREE.Mesh;
  readonly lines: THREE.LineSegments;
}

/** Joins all pieces into one geometry, with each piece's colour stored in its corners. */
export function buildSurface(entity: Entity, project: Project): THREE.BufferGeometry {
  const base = new THREE.Color(materialOf(entity.material).color);
  const color = new THREE.Color();
  const parts = piecesOf(entity, project).map((piece) => {
    const geometry = piece.geometry.index ? piece.geometry.toNonIndexed() : piece.geometry;
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
    geometry.deleteAttribute('uv');
    if (piece.color === undefined) color.copy(base);
    else color.setHex(piece.color);
    const count = geometry.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
  });
  return mergeGeometries(parts) ?? new THREE.BufferGeometry();
}

/** Draws the project's parts and keeps them in step with the data. */
export class EntityLayer {
  readonly materials = new MaterialLibrary();
  readonly root = new THREE.Group();
  mode: VisualMode = 'hologram';
  /** 0 = assembled, 1 = fully apart. Only the view changes, never the design. */
  private explode = 0;
  private visibleFloor: number | null = null;
  private readonly views = new Map<string, View>();
  private readonly shapes = new Map<string, Shape>();
  private readonly hovers: Record<HoverSource, string | null> = { mouse: null, left: null, right: null };
  private readonly matrix = new THREE.Matrix4();

  constructor(
    private readonly store: ProjectStore,
    private readonly invalidate: () => void,
  ) {
    store.onProject((project) => this.sync(project));
    store.onSelection(() => this.restyle());
  }

  get pickables(): THREE.Object3D[] {
    return this.root.children;
  }

  get count(): number {
    return this.views.size;
  }

  isVisible(entity: Entity): boolean {
    return !entity.hidden && (this.visibleFloor === null || entity.floor === this.visibleFloor);
  }

  get floorFilter(): number | null {
    return this.visibleFloor;
  }

  set floorFilter(floor: number | null) {
    this.visibleFloor = floor;
    this.sync(this.store.project, true);
  }

  get exploded(): number {
    return this.explode;
  }

  set exploded(amount: number) {
    this.explode = Math.min(1, Math.max(0, amount));
    this.sync(this.store.project, true);
  }

  setMode(mode: VisualMode): void {
    this.mode = mode;
    this.restyle();
  }

  setHover(source: HoverSource, id: string | null): void {
    if (this.hovers[source] === id) return;
    this.hovers[source] = id;
    this.restyle();
  }

  hovered(source: HoverSource): string | null {
    return this.hovers[source];
  }

  private sync(project: Project, all = false): void {
    const alive = new Set<string>();
    const moved = all || this.explode > 0;
    for (const entity of project.entities) {
      alive.add(entity.id);
      let view = this.views.get(entity.id);
      const linked = entity.type === 'wall' || entity.host !== null;
      if (view && view.entity === entity && !linked && !moved) continue;
      const key = `${geometryKey(entity, project)}|${entity.material}`;
      if (!view) {
        view = { entity, key: '', mesh: new THREE.Mesh(), lines: new THREE.LineSegments() };
        view.mesh.userData.entity = entity.id;
        view.mesh.matrixAutoUpdate = false;
        view.mesh.castShadow = view.mesh.receiveShadow = true;
        view.lines.raycast = () => {};
        view.mesh.add(view.lines);
        this.views.set(entity.id, view);
        this.root.add(view.mesh);
      }
      if (view.key !== key) this.setShape(view, key, entity, project);
      view.entity = entity;
      view.mesh.visible = this.isVisible(entity);
      const at = placementOf(entity, project);
      view.mesh.matrix.copy(matrixOf(at.position, at.rotation, entity.mirrored, this.matrix));
      view.mesh.matrixWorldNeedsUpdate = true;
    }
    for (const [id, view] of this.views) {
      if (alive.has(id)) continue;
      this.release(view.key);
      this.root.remove(view.mesh);
      this.views.delete(id);
      for (const source of Object.keys(this.hovers) as HoverSource[]) if (this.hovers[source] === id) this.hovers[source] = null;
    }
    if (this.explode > 0) this.spread(project);
    this.restyle();
  }

  private setShape(view: View, key: string, entity: Entity, project: Project): void {
    let shape = this.shapes.get(key);
    if (!shape) {
      const surface = buildSurface(entity, project);
      shape = { surface, edges: new THREE.EdgesGeometry(surface, 32), users: 0 };
      this.shapes.set(key, shape);
    }
    shape.users++;
    this.release(view.key);
    view.key = key;
    view.mesh.geometry = shape.surface;
    view.lines.geometry = shape.edges;
  }

  private release(key: string): void {
    const shape = this.shapes.get(key);
    if (!shape || --shape.users > 0) return;
    shape.surface.dispose();
    shape.edges.dispose();
    this.shapes.delete(key);
  }

  /** Pushes parts away from the middle, farther for parts that start farther out. */
  private spread(project: Project): void {
    const items = project.entities.filter((entity) => this.isVisible(entity));
    const total = boundsOfMany(items.map((entity) => entity.id), project);
    if (total.isEmpty() || items.length < 2) return;
    const middle = total.getCenter(new THREE.Vector3());
    const size = total.getSize(new THREE.Vector3()).length();
    const box = new THREE.Box3();
    const shift = new THREE.Vector3();
    items.forEach((entity, i) => {
      worldBounds(entity, project, box).getCenter(shift).sub(middle);
      if (shift.length() < size * 0.01) shift.set(0, (i % 2 ? 1 : -1) * size * 0.06 * (1 + (i % 5)), 0);
      shift.multiplyScalar(this.explode * 1.1);
      const { matrix } = this.views.get(entity.id)!.mesh;
      matrix.elements[12] += shift.x;
      matrix.elements[13] += shift.y;
      matrix.elements[14] += shift.z;
    });
  }

  private restyle(): void {
    const { selection } = this.store;
    const { mouse, left, right } = this.hovers;
    for (const [id, view] of this.views) {
      const highlight: Highlight = selection.has(id) ? 'selected' : id === mouse || id === left || id === right ? 'hover' : 'none';
      view.mesh.material = this.materials.surface(this.mode, highlight, materialOf(view.entity.material).metalness > 0.3);
      view.mesh.castShadow = this.mode === 'solid' || this.mode === 'hologram';
      view.lines.material = this.materials.edge(this.mode, highlight, view.entity.locked);
    }
    this.invalidate();
  }
}
