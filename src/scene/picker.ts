import * as THREE from 'three';
import type { EntityLayer } from './entityLayer';
import type { Viewport } from './viewport';
import type { WireLayer } from './wireLayer';

/** Finds the part, wire or surface point under a screen point. */
export class Picker {
  readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly hits: THREE.Intersection[] = [];
  /** World position of the last successful pick. */
  readonly point = new THREE.Vector3();

  constructor(
    private readonly viewport: Viewport,
    private readonly layer: EntityLayer,
    private readonly wires: WireLayer,
  ) {}

  /**
   * x, y run from 0 to 1 across the viewport. With `reachPx`, near misses also
   * count, because a fingertip is less exact than a mouse.
   */
  pick(x: number, y: number, reachPx = 0): string | null {
    return this.near(x, y, reachPx, (u, v) => this.cast(u, v, this.layer.pickables, 'entity'));
  }

  pickWire(x: number, y: number, reachPx = 5): string | null {
    return this.near(x, y, reachPx, (u, v) => this.cast(u, v, this.wires.root.children, 'wire'));
  }

  /** Where the pointer meets a horizontal plane, or null if it points at the sky. */
  ground(x: number, y: number, height = 0): THREE.Vector3 | null {
    this.aim(x, y);
    const hit = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), new THREE.Vector3());
    return hit && hit.distanceTo(this.viewport.controls.target) < this.viewport.distance * 20 ? hit : null;
  }

  aim(x: number, y: number): THREE.Ray {
    this.ndc.set(x * 2 - 1, 1 - y * 2);
    this.raycaster.setFromCamera(this.ndc, this.viewport.camera);
    return this.raycaster.ray;
  }

  private near(x: number, y: number, reachPx: number, cast: (u: number, v: number) => string | null): string | null {
    const direct = cast(x, y);
    if (direct !== null || reachPx === 0) return direct;
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const near = cast(x + (Math.cos(angle) * reachPx) / this.viewport.width, y + (Math.sin(angle) * reachPx) / this.viewport.height);
      if (near !== null) return near;
    }
    return null;
  }

  private cast(x: number, y: number, objects: readonly THREE.Object3D[], key: 'entity' | 'wire'): string | null {
    this.aim(x, y);
    this.hits.length = 0;
    this.raycaster.intersectObjects(objects as THREE.Object3D[], false, this.hits);
    const planes = this.layer.materials.clipping;
    const hit = this.hits.find((item) => item.object.visible && item.object.userData[key] && planes.every((plane) => plane.distanceToPoint(item.point) > 0));
    if (!hit) return null;
    this.point.copy(hit.point);
    return hit.object.userData[key] as string;
  }
}
