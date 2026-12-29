import * as THREE from 'three';
import type { Project } from '../core/model';
import { wallSegment } from '../geometry/rooms';
import type { Picker } from '../scene/picker';
import type { Viewport } from '../scene/viewport';
import type { PointerTool } from './pointerTool';

const DEGREES = Math.PI / 180;

/** Drag along the floor to draw a wall. Ends catch other walls, angles catch 15° steps. */
export class WallTool implements PointerTool {
  readonly hint = 'Drag on the floor to draw a wall. Ends join walls that are close.';
  from: THREE.Vector3 | null = null;
  to: THREE.Vector3 | null = null;

  constructor(
    private readonly viewport: Viewport,
    private readonly picker: Picker,
    private readonly project: () => Project,
    private readonly elevation: () => { floor: number; height: number },
    private readonly create: (from: THREE.Vector3, to: THREE.Vector3) => void,
  ) {}

  hover(x: number, y: number): void {
    this.to = this.catchPoint(x, y);
    this.viewport.invalidate();
  }

  down(x: number, y: number): void {
    this.from = this.catchPoint(x, y);
    this.to = this.from;
  }

  move(x: number, y: number): void {
    if (!this.from) return;
    this.to = this.catchPoint(x, y, this.from);
    this.viewport.invalidate();
  }

  up(x: number, y: number): void {
    this.move(x, y);
    const { from, to } = this;
    this.from = null;
    if (from && to && from.distanceTo(to) >= 50) this.create(from, to);
    this.viewport.invalidate();
  }

  cancel(): boolean {
    const busy = this.from !== null;
    this.from = this.to = null;
    this.viewport.invalidate();
    return busy;
  }

  private catchPoint(x: number, y: number, from?: THREE.Vector3): THREE.Vector3 | null {
    const { floor, height } = this.elevation();
    const point = this.picker.ground(x, y, height);
    if (!point) return from ? this.to : null;
    const reach = this.viewport.mmPerPixel * 22;
    let best: { distance: number; at: { x: number; z: number } } | null = null;
    for (const wall of this.project().entities) {
      if (wall.type !== 'wall' || wall.floor !== floor) continue;
      const { a, b } = wallSegment(wall);
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz)));
      // Corners are preferred over the middle of a wall.
      for (const [at, bonus] of [[a, 0], [b, 0], [{ x: a.x + t * dx, z: a.z + t * dz }, reach * 0.4]] as const) {
        const distance = Math.hypot(at.x - point.x, at.z - point.z) + bonus;
        if (distance < (best?.distance ?? reach)) best = { distance, at };
      }
    }
    if (best) return point.set(best.at.x, height, best.at.z);
    if (from) {
      const length = Math.round(Math.hypot(point.x - from.x, point.z - from.z) / 50) * 50;
      const raw = Math.atan2(point.z - from.z, point.x - from.x) / DEGREES;
      const nearest = Math.round(raw / 15) * 15;
      const angle = (Math.abs(nearest - raw) < 5 ? nearest : raw) * DEGREES;
      return point.set(from.x + Math.cos(angle) * length, height, from.z + Math.sin(angle) * length);
    }
    return point.set(Math.round(point.x / 50) * 50, height, Math.round(point.z / 50) * 50);
  }
}

/** Click corners on the floor to draw an outline, then close it to make a solid. */
export class SketchTool implements PointerTool {
  readonly hint = 'Click corners on the floor. Click the first corner again, or press Enter, to finish.';
  readonly points: THREE.Vector3[] = [];
  next: THREE.Vector3 | null = null;

  constructor(
    private readonly viewport: Viewport,
    private readonly picker: Picker,
    private readonly grid: () => number,
    private readonly create: (points: readonly THREE.Vector3[]) => void,
  ) {}

  hover(x: number, y: number): void {
    this.next = this.at(x, y);
    this.viewport.invalidate();
  }

  down(x: number, y: number): void {
    const point = this.at(x, y);
    if (!point) return;
    const [first] = this.points;
    if (first && this.points.length > 2 && point.distanceTo(first) < this.viewport.mmPerPixel * 16) return this.finish();
    if (!this.points.some((other) => other.distanceTo(point) < 1e-3)) this.points.push(point);
    this.viewport.invalidate();
  }

  move(): void {}
  up(): void {}

  finish(): void {
    if (this.points.length < 3) return;
    const done = this.points.splice(0);
    this.create(done);
    this.viewport.invalidate();
  }

  cancel(): boolean {
    const busy = this.points.length > 0;
    this.points.length = 0;
    this.viewport.invalidate();
    return busy;
  }

  private at(x: number, y: number): THREE.Vector3 | null {
    const point = this.picker.ground(x, y);
    const step = Math.max(this.grid(), 1);
    return point?.set(Math.round(point.x / step) * step, 0, Math.round(point.z / step) * step) ?? null;
  }
}
