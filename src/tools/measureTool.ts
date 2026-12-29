import * as THREE from 'three';
import type { EntityLayer } from '../scene/entityLayer';
import type { Picker } from '../scene/picker';
import type { Viewport } from '../scene/viewport';
import type { WireLayer } from '../scene/wireLayer';
import type { PointerTool } from './pointerTool';

export interface Measurement { readonly from: THREE.Vector3; readonly to: THREE.Vector3 }

/** Click two points. It prefers corners and pins, then the exact surface point. */
export class MeasureTool implements PointerTool {
  readonly hint = 'Click two points to measure. It catches corners and pins.';
  readonly results: Measurement[] = [];
  start: THREE.Vector3 | null = null;
  end: THREE.Vector3 | null = null;

  constructor(
    private readonly viewport: Viewport,
    private readonly picker: Picker,
    private readonly layer: EntityLayer,
    private readonly wires: WireLayer,
    private readonly changed: () => void,
  ) {}

  hover(x: number, y: number, reachPx: number): void {
    this.end = this.find(x, y, reachPx);
    this.viewport.invalidate();
  }

  down(x: number, y: number, reachPx: number): void {
    const point = this.find(x, y, reachPx);
    if (!point) return;
    if (!this.start) this.start = point;
    else {
      if (point.distanceTo(this.start) > 1e-3) this.results.push({ from: this.start, to: point });
      if (this.results.length > 20) this.results.shift();
      this.start = null;
      this.changed();
    }
    this.viewport.invalidate();
  }

  move(): void {}
  up(): void {}

  cancel(): boolean {
    const busy = this.start !== null || this.results.length > 0;
    this.start = this.end = null;
    this.results.length = 0;
    this.changed();
    this.viewport.invalidate();
    return busy;
  }

  private find(x: number, y: number, reachPx: number): THREE.Vector3 | null {
    const reach = Math.max(reachPx, 12);
    const pin = this.wires.pinAt(x, y, reach);
    if (pin) return pin.point.clone();
    this.picker.aim(x, y);
    const hit = this.picker.raycaster.intersectObjects(this.layer.pickables, false).find((item) => item.object.visible);
    if (!hit) return this.picker.ground(x, y);
    // Offer the three corners of the triangle under the pointer.
    const { geometry, matrixWorld } = hit.object as THREE.Mesh;
    const position = geometry.getAttribute('position');
    const at = new THREE.Vector2();
    let best = hit.point.clone();
    let gap = reach;
    if (hit.face) {
      for (const index of [hit.face.a, hit.face.b, hit.face.c]) {
        const corner = new THREE.Vector3().fromBufferAttribute(position, index).applyMatrix4(matrixWorld);
        this.viewport.toScreen(corner, at);
        const distance = Math.hypot((at.x - x) * this.viewport.width, (at.y - y) * this.viewport.height);
        if (distance < gap) {
          gap = distance;
          best = corner;
        }
      }
    }
    return best;
  }
}
