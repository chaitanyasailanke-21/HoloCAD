import * as THREE from 'three';
import type { Entity } from '../core/model';
import { formatArea, formatLength } from '../core/units';
import type { ProjectStore } from '../core/store';
import { boundsOf, boundsOfMany, placementOf, worldBounds } from '../geometry/entityGeometry';
import { matrixOf } from '../core/math3';
import { findRooms } from '../geometry/rooms';
import type { SketchTool, WallTool } from '../tools/drawTools';
import type { MeasureTool } from '../tools/measureTool';
import type { ScreenBox } from '../tools/mouseTool';
import type { EntityLayer } from './entityLayer';
import type { Viewport } from './viewport';
import type { WireLayer } from './wireLayer';

const CYAN = '#3fd8ff';
const AMBER = '#ffb648';
const TEXT = '#dcebf0';

export interface AnnotationSources {
  viewport: Viewport; store: ProjectStore; layer: EntityLayer; wires: WireLayer;
  measure: MeasureTool; wall: WallTool; sketch: SketchTool;
  /** Live text beside the selection, such as "45° around Y". */
  readout(): string;
}

/** Names, dimensions, measurements and drafts drawn over the 3D view. */
export class Annotations {
  readonly canvas = document.createElement('canvas');
  box: ScreenBox | null = null;
  boxHint = '';
  showRooms = true;
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly at = new THREE.Vector2();
  private width = 0;
  private height = 0;

  constructor(private readonly from: AnnotationSources) {
    this.canvas.className = 'annotations';
    this.canvas.setAttribute('aria-hidden', 'true');
  }

  draw = (): void => {
    const { viewport, store, layer, measure } = this.from;
    this.resize();
    const { ctx } = this;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.font = "13px 'Segoe UI', system-ui, sans-serif";
    if (layer.exploded === 0) {
      if (this.showRooms) this.drawRooms();
      if (store.selection.size) this.drawSelection();
    }
    for (const id of ['mouse', 'left', 'right'] as const) {
      const hovered = layer.hovered(id);
      const entity = hovered && !store.selection.has(hovered) ? store.project.entities.find((item) => item.id === hovered) : null;
      if (entity) this.nameTag(entity);
    }
    for (const { from, to } of measure.results) this.distance(from, to, AMBER);
    if (measure.start && measure.end) this.distance(measure.start, measure.end, AMBER);
    this.drawDrafts();
    const pin = this.from.wires.hoveredPin;
    if (pin && this.screen(pin.point)) {
      this.ring(this.at.x, this.at.y, 9, CYAN);
      this.label(`${pin.pin}${pin.def.note ? `  ${pin.def.note}` : ''}`, this.at.x + 14, this.at.y - 14, CYAN);
    }
    if (this.box) {
      const { x0, y0, x1, y1 } = this.box;
      ctx.strokeStyle = CYAN;
      ctx.fillStyle = 'rgba(63, 216, 255, 0.08)';
      ctx.setLineDash([8, 5]);
      ctx.lineWidth = 1.5;
      ctx.fillRect(x0 * viewport.width, y0 * viewport.height, (x1 - x0) * viewport.width, (y1 - y0) * viewport.height);
      ctx.strokeRect(x0 * viewport.width, y0 * viewport.height, (x1 - x0) * viewport.width, (y1 - y0) * viewport.height);
      ctx.setLineDash([]);
      if (this.boxHint) this.label(this.boxHint, ((x0 + x1) / 2) * viewport.width, y0 * viewport.height - 16, CYAN, 'center');
    }
  };

  private screen(point: THREE.Vector3): boolean {
    const { viewport } = this.from;
    const front = viewport.toScreen(point, this.at);
    this.at.set(this.at.x * viewport.width, this.at.y * viewport.height);
    return front;
  }

  private nameTag(entity: Entity): void {
    const box = worldBounds(entity, this.from.store.project);
    if (this.screen(new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2))) this.label(entity.name, this.at.x, this.at.y - 16, TEXT, 'center');
  }

  /** Name, ring on the ground, and size lines along the part's own axes. */
  private drawSelection(): void {
    const { store } = this.from;
    const { project, selection } = store;
    const box = boundsOfMany(selection, project);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.hypot(size.x, size.z) / 2 + this.from.viewport.mmPerPixel * 8;
    this.ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const angle = (i / 64) * Math.PI * 2;
      if (!this.screen(new THREE.Vector3(center.x + Math.cos(angle) * radius, box.min.y, center.z + Math.sin(angle) * radius))) return;
      this.ctx.lineTo(this.at.x, this.at.y);
    }
    this.ctx.strokeStyle = 'rgba(63, 216, 255, 0.55)';
    this.ctx.lineWidth = 1.5;
    this.ctx.stroke();

    const single = store.single;
    if (single) this.sizeLines(single);
    if (!this.screen(new THREE.Vector3(center.x, box.max.y, center.z))) return;
    const { x, y } = this.at;
    const name = single ? single.name : `${selection.size} parts`;
    this.label(single?.locked ? `${name} (locked)` : name, x, y - 30, CYAN, 'center');
    const readout = this.from.readout();
    if (readout) this.label(readout, x, y - 56, AMBER, 'center');
  }

  private sizeLines(entity: Entity): void {
    const { viewport, store } = this.from;
    const { project } = store;
    const { min, max } = boundsOf(entity, project);
    const place = placementOf(entity, project);
    const matrix = matrixOf(place.position, place.rotation, entity.mirrored);
    const gap = viewport.mmPerPixel * 14;
    // Draw along the edges that face the viewer.
    const eye = viewport.camera.position.clone().applyMatrix4(matrix.clone().invert());
    const nearX = eye.x > (min.x + max.x) / 2 ? max.x + gap : min.x - gap;
    const nearZ = eye.z > (min.z + max.z) / 2 ? max.z + gap : min.z - gap;
    const lines: [THREE.Vector3, THREE.Vector3][] = [
      [new THREE.Vector3(min.x, min.y, nearZ), new THREE.Vector3(max.x, min.y, nearZ)],
      [new THREE.Vector3(nearX, min.y, min.z), new THREE.Vector3(nearX, min.y, max.z)],
      [new THREE.Vector3(nearX, min.y, nearZ), new THREE.Vector3(nearX, max.y, nearZ)],
    ];
    for (const [a, b] of lines) if (a.distanceTo(b) / viewport.mmPerPixel > 34) this.distance(a.applyMatrix4(matrix), b.applyMatrix4(matrix), 'rgba(143, 169, 179, 0.9)');
  }

  private distance(a: THREE.Vector3, b: THREE.Vector3, color: string): void {
    const { ctx } = this;
    if (!this.screen(a)) return;
    const [x, y] = [this.at.x, this.at.y];
    if (!this.screen(b)) return;
    const length = Math.hypot(this.at.x - x, this.at.y - y) || 1;
    const nx = (-(this.at.y - y) / length) * 5;
    const ny = ((this.at.x - x) / length) * 5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(this.at.x, this.at.y);
    ctx.moveTo(x - nx, y - ny);
    ctx.lineTo(x + nx, y + ny);
    ctx.moveTo(this.at.x - nx, this.at.y - ny);
    ctx.lineTo(this.at.x + nx, this.at.y + ny);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    this.label(formatLength(a.distanceTo(b), this.from.store.project.units), (x + this.at.x) / 2, (y + this.at.y) / 2, color === AMBER ? AMBER : TEXT, 'center');
  }

  private drawRooms(): void {
    const { project } = this.from.store;
    if (project.workspace !== 'architecture') return;
    project.floors.forEach((floor, index) => {
      if (this.from.layer.floorFilter !== null && this.from.layer.floorFilter !== index) return;
      // Upper rooms are only labelled when that floor is shown alone, to keep the view readable.
      if (this.from.layer.floorFilter === null && index > 0) return;
      const walls = project.entities.filter((entity) => entity.type === 'wall' && entity.floor === index && !entity.hidden);
      for (const room of findRooms(walls)) {
        if (this.screen(new THREE.Vector3(room.center.x, floor.elevation, room.center.z))) this.label(formatArea(room.area), this.at.x, this.at.y, TEXT, 'center');
      }
    });
  }

  private drawDrafts(): void {
    const { wall, sketch, viewport } = this.from;
    const { ctx } = this;
    if (wall.from && wall.to) this.distance(wall.from, wall.to, AMBER);
    else if (wall.to && this.screen(wall.to)) this.ring(this.at.x, this.at.y, 6, AMBER);
    if (!sketch.points.length && !sketch.next) return;
    ctx.beginPath();
    for (const point of [...sketch.points, ...(sketch.next ? [sketch.next] : [])]) if (this.screen(point)) ctx.lineTo(this.at.x, this.at.y);
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 2;
    ctx.stroke();
    for (const point of sketch.points) if (this.screen(point)) this.ring(this.at.x, this.at.y, 5, AMBER);
    const last = sketch.points[sketch.points.length - 1];
    if (last && sketch.next && last.distanceTo(sketch.next) > viewport.mmPerPixel * 20) this.distance(last, sketch.next, AMBER);
  }

  private ring(x: number, y: number, radius: number, color: string): void {
    this.ctx.beginPath();
    this.ctx.arc(x, y, radius, 0, Math.PI * 2);
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = 2;
    this.ctx.stroke();
  }

  private label(text: string, x: number, y: number, color: string, align: 'left' | 'center' = 'left'): void {
    const { ctx } = this;
    const width = ctx.measureText(text).width;
    const left = align === 'center' ? x - width / 2 : x;
    ctx.fillStyle = 'rgba(5, 8, 11, 0.78)';
    ctx.fillRect(left - 6, y - 11, width + 12, 22);
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, left, y + 1);
  }

  private resize(): void {
    const { width, height } = this.from.viewport;
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    const ratio = Math.min(window.devicePixelRatio, 2);
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
}
