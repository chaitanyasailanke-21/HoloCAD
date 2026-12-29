import * as THREE from 'three';
import { findEntity, type PinRef, type Project, type Wire } from '../core/model';
import type { ProjectStore } from '../core/store';
import { analyse } from '../circuits/nets';
import { pinPosition, pinsOf } from '../geometry/entityGeometry';
import { partDef } from '../parts/registry';
import type { PinDef } from '../parts/types';
import { VISUAL } from '../visual';
import type { EntityLayer } from './entityLayer';
import type { Viewport } from './viewport';

export interface PinHit extends PinRef { readonly point: THREE.Vector3; readonly def: PinDef }

const RADIUS = 0.45;

/** A gentle arc above the parts. Each wire rises a little differently so they stay apart. */
export function wirePath(from: THREE.Vector3, to: THREE.Vector3, index = 0): THREE.CatmullRomCurve3 {
  const lift = 5 + from.distanceTo(to) * 0.22 + (index % 7) * 1.7;
  const top = Math.max(from.y, to.y) + lift;
  return new THREE.CatmullRomCurve3([
    from.clone(), new THREE.Vector3(from.x, from.y + lift * 0.45, from.z),
    new THREE.Vector3().lerpVectors(from, to, 0.3).setY(top), new THREE.Vector3().lerpVectors(from, to, 0.7).setY(top),
    new THREE.Vector3(to.x, to.y + lift * 0.45, to.z), to.clone(),
  ], false, 'centripetal');
}

/** Draws wires and pins, and finds the pin nearest to a pointer. */
export class WireLayer {
  readonly root = new THREE.Group();
  selected: string | null = null;
  onSelect: (() => void) | null = null;
  private readonly meshes = new Map<string, { mesh: THREE.Mesh; key: string }>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly dots: THREE.Points;
  private readonly draft = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x8becff }));
  private pins: PinHit[] = [];
  private showAll = false;
  private target: PinHit | null = null;

  constructor(
    private readonly store: ProjectStore,
    private readonly layer: EntityLayer,
    private readonly viewport: Viewport,
  ) {
    this.dots = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 9, sizeAttenuation: false, vertexColors: true, depthTest: false, transparent: true, map: dotTexture() }));
    this.dots.renderOrder = 5;
    this.dots.frustumCulled = false;
    this.draft.visible = false;
    this.root.add(this.dots, this.draft);
    store.onProject(() => this.sync());
    store.onSelection(() => this.syncPins());
  }

  /** While wiring, every pin is shown; otherwise only pins of selected parts. */
  set wiring(on: boolean) {
    this.showAll = on;
    this.syncPins();
  }

  get visiblePins(): readonly PinHit[] {
    return this.pins;
  }

  get hoveredPin(): PinHit | null {
    return this.target;
  }

  setHoveredPin(pin: PinHit | null): void {
    if (this.target?.entity === pin?.entity && this.target?.pin === pin?.pin) return;
    this.target = pin;
    this.viewport.invalidate();
  }

  select(id: string | null): void {
    if (this.selected === id) return;
    this.selected = id;
    this.sync();
    this.onSelect?.();
  }

  /** Nearest visible pin to a screen point, within `reach` pixels. */
  pinAt(x: number, y: number, reach: number): PinHit | null {
    const at = new THREE.Vector2();
    let best: PinHit | null = null;
    let bestDistance = reach;
    for (const pin of this.pins) {
      if (!this.viewport.toScreen(pin.point, at)) continue;
      const distance = Math.hypot((at.x - x) * this.viewport.width, (at.y - y) * this.viewport.height);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = pin;
      }
    }
    return best;
  }

  /** Live wire from a pin to the pointer. */
  showDraft(from: THREE.Vector3 | null, to?: THREE.Vector3): void {
    this.draft.visible = from !== null;
    if (from && to && from.distanceToSquared(to) > 1) {
      this.draft.geometry.dispose();
      this.draft.geometry = new THREE.TubeGeometry(wirePath(from, to), 24, RADIUS, 6);
    }
    this.viewport.invalidate();
  }

  /** Call when the view changed without the project changing. */
  refresh(): void {
    this.sync();
  }

  private sync(): void {
    const { project } = this.store;
    // The whole net lights up when one of its wires is selected.
    const wire = project.wires.find((item) => item.id === this.selected);
    if (this.selected && !wire) {
      this.selected = null;
      this.onSelect?.();
    }
    const net = wire ? analyse(project).netOf(wire.from.entity, wire.from.pin) : undefined;
    const alive = new Set<string>();
    project.wires.forEach((item, index) => {
      alive.add(item.id);
      this.place(project, item, index, item.id === this.selected ? 2 : net?.wires.includes(item.id) ? 1 : 0);
    });
    for (const [id, { mesh }] of this.meshes) {
      if (alive.has(id)) continue;
      mesh.geometry.dispose();
      this.root.remove(mesh);
      this.meshes.delete(id);
    }
    this.syncPins();
  }

  private place(project: Project, wire: Wire, index: number, glow: 0 | 1 | 2): void {
    const from = pointOf(project, wire.from);
    const to = pointOf(project, wire.to);
    let entry = this.meshes.get(wire.id);
    if (!entry) {
      entry = { mesh: new THREE.Mesh(), key: '' };
      entry.mesh.userData.wire = wire.id;
      this.meshes.set(wire.id, entry);
      this.root.add(entry.mesh);
    }
    const seen = [wire.from, wire.to].every((ref) => {
      const entity = findEntity(project, ref.entity);
      return entity && this.layer.isVisible(entity);
    });
    entry.mesh.visible = !!from && !!to && seen && this.layer.exploded === 0;
    if (!from || !to) return;
    const key = `${from.toArray()}|${to.toArray()}|${index}|${glow > 0}`;
    if (entry.key !== key) {
      entry.key = key;
      entry.mesh.geometry.dispose();
      entry.mesh.geometry = new THREE.TubeGeometry(wirePath(from, to, index), 28, glow ? RADIUS * 1.7 : RADIUS, 7);
    }
    entry.mesh.material = this.material(wire.color, glow);
  }

  private material(color: string, glow: 0 | 1 | 2): THREE.Material {
    const key = `${color}|${glow}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: [0.25, 0.7, 1.1][glow], roughness: 0.6 });
      this.materials.set(key, material);
    }
    return material;
  }

  private syncPins(): void {
    const { project, selection } = this.store;
    this.pins = [];
    const colors: number[] = [];
    const color = new THREE.Color();
    if (this.layer.exploded === 0) {
      for (const entity of project.entities) {
        if (!partDef(entity.type)?.pins || !this.layer.isVisible(entity) || (!this.showAll && !selection.has(entity.id))) continue;
        for (const def of pinsOf(entity)) {
          this.pins.push({ entity: entity.id, pin: def.name, def, point: new THREE.Vector3(...pinPosition(entity, project, def)) });
          const { ground, power, signal, passive } = VISUAL.pins;
          color.setHex(def.kind === 'ground' ? ground : def.kind.startsWith('power') ? power : def.kind === 'passive' ? passive : signal);
          colors.push(color.r, color.g, color.b);
        }
      }
    }
    this.dots.geometry.dispose();
    this.dots.geometry = new THREE.BufferGeometry().setFromPoints(this.pins.map((pin) => pin.point));
    this.dots.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    this.dots.visible = this.pins.length > 0;
    this.viewport.invalidate();
  }
}

function pointOf(project: Project, ref: PinRef): THREE.Vector3 | null {
  const entity = findEntity(project, ref.entity);
  const pin = entity && pinsOf(entity).find((item) => item.name === ref.pin);
  return entity && pin ? new THREE.Vector3(...pinPosition(entity, project, pin)) : null;
}

function dotTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.arc(16, 16, 13, 0, Math.PI * 2);
  ctx.fill();
  return new THREE.CanvasTexture(canvas);
}
