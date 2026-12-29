import * as THREE from 'three';
import { VIEW } from '../config';
import { fromVector } from '../core/math3';
import { findEntity, type Vec3 } from '../core/model';
import type { ProjectStore } from '../core/store';
import { movable, moveOps } from '../geometry/transforms';
import type { HoverSource } from '../scene/entityLayer';
import type { Viewport } from '../scene/viewport';
import { depthDistance, levelDirection, rayPlanePoint, type MoveMode } from './dragMath';
import { snapDelta, snapToPort, type SnapResult } from './snapping';

const UP = new THREE.Vector3(0, 1, 0);

export interface SnapSettings { enabled: boolean; grid: number }

/**
 * Moves the selected parts, for the mouse or a hand. The gap between pointer and part is
 * stored at the start, so parts never jump, and one full drag is one undo step.
 */
export class DragTool {
  mode: MoveMode = 'ground';
  readonly snap: SnapSettings = { enabled: true, grid: 1 };
  /** Latest snap, for the on-screen note. */
  snapped: SnapResult['kind'] = 'none';
  onRefused: ((message: string) => void) | null = null;
  private owner: HoverSource | null = null;
  private ids: string[] = [];
  private label = '';
  private activeMode: MoveMode = 'ground';
  private startScale = 1;
  private startDistance = 1;
  private readonly grab = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly planeNormal = new THREE.Vector3();
  private readonly viewDirection = new THREE.Vector3();
  private readonly hit = new THREE.Vector3();
  private readonly shift = new THREE.Vector3();
  private readonly ndc = new THREE.Vector2();
  private readonly raycaster = new THREE.Raycaster();

  constructor(
    private readonly viewport: Viewport,
    private readonly store: ProjectStore,
  ) {}

  get activeOwner(): HoverSource | null {
    return this.owner;
  }

  /** `scale` is the hand's apparent size (or a mouse stand-in), used only for depth. */
  begin(owner: HoverSource, id: string, grabPoint: THREE.Vector3, x: number, y: number, scale: number): boolean {
    const entity = findEntity(this.store.project, id);
    if (this.owner !== null || !entity) return false;
    if (!this.store.selection.has(id)) this.store.select([id]);
    this.ids = [...this.store.selection];
    if (movable(this.store.project, this.ids).length === 0) {
      this.onRefused?.(`${entity.name} is locked. Unlock it to move it.`);
      return false;
    }
    this.label = this.ids.length === 1 ? `Move ${entity.name}` : `Move ${this.ids.length} parts`;
    // A door or window slides in its wall, which always means facing you.
    this.activeMode = entity.host ? 'facing' : this.mode;
    this.grab.copy(grabPoint);
    if (this.activeMode === 'facing') levelDirection(this.viewport.camera.getWorldDirection(this.planeNormal));
    else this.planeNormal.copy(UP);
    this.startScale = scale;
    this.viewDirection.copy(grabPoint).sub(this.viewport.camera.position);
    this.startDistance = this.viewDirection.length();
    levelDirection(this.viewDirection);
    if (this.activeMode !== 'depth') {
      // Fall back to the camera-facing plane if the ground plane is edge-on.
      if (!this.project(x, y)) {
        this.viewport.camera.getWorldDirection(this.planeNormal);
        if (!this.project(x, y)) return false;
      }
      this.offset.copy(this.hit);
    }
    this.snapped = 'none';
    this.shift.set(0, 0, 0);
    this.owner = owner;
    return true;
  }

  move(owner: HoverSource, x: number, y: number, scale: number): void {
    if (this.owner !== owner) return;
    if (this.activeMode === 'depth') {
      const distance = depthDistance(this.startDistance, scale / this.startScale, VIEW.depthGain, this.startDistance * 0.1, this.startDistance * VIEW.maxDragFactor);
      this.shift.copy(this.viewDirection).multiplyScalar(distance - this.startDistance);
    } else {
      if (!this.project(x, y)) return;
      this.shift.copy(this.hit).sub(this.offset);
    }
    // A mouse is exact enough to snap while moving. A hand snaps when it lets go.
    this.apply(owner === 'mouse');
  }

  /** Keeps the parts where they are and stores the drag as one undo step. */
  end(owner: HoverSource): void {
    if (this.owner !== owner) return;
    this.owner = null;
    if (!this.store.previewing) return;
    if (owner !== 'mouse') this.apply(true);
    if (this.snap.enabled && this.ids.length === 1) {
      const joined = snapToPort(this.store.project, this.ids[0], this.viewport.mmPerPixel * 28);
      if (joined) {
        const at = joined[0];
        const entity = findEntity(this.store.committed, this.ids[0]);
        if (entity && at.type === 'UPDATE') this.store.preview([at]);
      }
    }
    this.store.commitPreview(this.label);
  }

  /** Puts the parts back where the drag began. */
  cancel(): void {
    if (this.owner === null) return;
    this.owner = null;
    this.store.cancelPreview();
  }

  private apply(snap: boolean): void {
    const base = this.store.committed;
    let delta: Vec3 = fromVector(this.shift);
    this.snapped = 'none';
    if (snap && this.snap.enabled) {
      const flat = this.activeMode !== 'facing';
      const result = snapDelta(base, this.ids, delta, this.viewport.mmPerPixel * 9, this.snap.grid, { x: true, y: !flat, z: true });
      delta = result.delta;
      this.snapped = result.kind;
    }
    if (delta.every((value) => value === 0) && !this.store.previewing) return;
    this.store.preview(moveOps(base, this.ids, delta));
  }

  private project(x: number, y: number): boolean {
    this.ndc.set(x * 2 - 1, 1 - y * 2);
    this.raycaster.setFromCamera(this.ndc, this.viewport.camera);
    const far = this.viewport.distance * VIEW.maxDragFactor + (this.viewport.isOrthographic ? 1e6 : 0);
    return rayPlanePoint(this.raycaster.ray, this.grab, this.planeNormal, far, this.hit);
  }
}
