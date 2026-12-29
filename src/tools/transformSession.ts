import * as THREE from 'three';
import { fromVector } from '../core/math3';
import type { Vec3 } from '../core/model';
import type { Operation } from '../core/operations';
import type { ProjectStore } from '../core/store';
import { boundsOfMany, placementOf } from '../geometry/entityGeometry';
import { movable, moveOps, rotateOps, scaledParams, scaleOps, turn, type AxisName } from '../geometry/transforms';
import { reduceAll } from '../core/operations';

/**
 * One continuous move, turn and resize of the selection about its centre. Used by the
 * mouse handles and by two hands. The whole session is a single undo step.
 */
export class TransformSession {
  readonly pivot: Vec3;
  readonly ids: readonly string[];
  readonly resizable: boolean;
  private touched = false;

  constructor(private readonly store: ProjectStore) {
    this.ids = [...store.selection];
    const { project } = store;
    const items = movable(project, this.ids);
    // A single part turns about its own origin; several turn about their shared centre.
    this.pivot = items.length === 1 ? placementOf(items[0], project).position : fromVector(boundsOfMany(this.ids, project).getCenter(new THREE.Vector3()));
    this.resizable = items.some((entity) => Object.keys(scaledParams(entity, 1.5)).length > 0);
  }

  get empty(): boolean {
    return movable(this.store.committed, this.ids).length === 0;
  }

  update(change: { move?: Vec3; axis?: AxisName; degrees?: number; factor?: number; stretch?: AxisName }): void {
    const base = this.store.committed;
    const ops: Operation[] = [];
    // Each step works on the result of the one before it.
    const stage = (make: (project: typeof base) => Operation[]): void => void ops.push(...make(reduceAll(base, ops)));
    if (change.factor && change.factor !== 1) stage((project) => scaleOps(project, this.ids, change.factor!, this.pivot, change.stretch));
    if (change.axis && change.degrees) stage((project) => rotateOps(project, this.ids, turn(change.axis!, change.degrees!), this.pivot));
    if (change.move) stage((project) => moveOps(project, this.ids, change.move!));
    this.touched ||= ops.length > 0;
    if (this.touched) this.store.preview(ops);
  }

  commit(label: string): void {
    if (this.touched) this.store.commitPreview(label);
  }

  cancel(): void {
    if (this.touched) this.store.cancelPreview();
  }
}
