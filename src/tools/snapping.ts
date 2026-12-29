import { Box3, Vector3 } from 'three';
import type { Vec3 } from '../core/model';
import { findEntity, type Project } from '../core/model';
import { place, toQuaternion, vec } from '../core/math3';
import type { Operation } from '../core/operations';
import { boundsOfMany, portsOf, worldBounds } from '../geometry/entityGeometry';
import { attachOps, movable } from '../geometry/transforms';

export interface SnapResult {
  readonly delta: Vec3;
  /** What it lined up with, for the on-screen note. */
  readonly kind: 'none' | 'grid' | 'face' | 'edge' | 'corner';
}

const AXES = ['x', 'y', 'z'] as const;

/**
 * Lines the moving parts up with others: one matching axis is a face or centre, two an
 * edge, three a corner. Axes without a match fall back to the grid. Works on bounding boxes.
 */
export function snapDelta(project: Project, ids: Iterable<string>, delta: Vec3, reach: number, grid: number, axes = { x: true, y: true, z: true }): SnapResult {
  const moving = new Set(movable(project, ids).map((entity) => entity.id));
  const box = boundsOfMany(moving, project);
  if (box.isEmpty()) return { delta, kind: 'none' };
  const moved = box.clone().translate(new Vector3(...delta));
  const other = new Box3();
  const best = { x: reach, y: reach, z: reach };
  const shift = { x: 0, y: 0, z: 0 };
  const found = { x: false, y: false, z: false };
  const consider = (axis: 'x' | 'y' | 'z', gap: number): void => {
    if (Math.abs(gap) >= Math.abs(best[axis])) return;
    best[axis] = gap;
    shift[axis] = gap;
    found[axis] = true;
  };
  const grown = moved.clone().expandByScalar(reach);
  for (const entity of project.entities) {
    if (moving.has(entity.id) || entity.hidden || (entity.host && moving.has(entity.host))) continue;
    worldBounds(entity, project, other);
    if (!grown.intersectsBox(other)) continue;
    for (const axis of AXES) {
      if (!axes[axis]) continue;
      consider(axis, other.max[axis] - moved.min[axis]);
      consider(axis, other.min[axis] - moved.max[axis]);
      consider(axis, other.min[axis] - moved.min[axis]);
      consider(axis, other.max[axis] - moved.max[axis]);
      consider(axis, (other.min[axis] + other.max[axis] - moved.min[axis] - moved.max[axis]) / 2);
    }
  }
  // The floor counts as a face.
  if (axes.y) consider('y', -moved.min.y);
  const matches = AXES.filter((axis) => found[axis]).length;
  let onGrid = false;
  const result = AXES.map((axis, i) => {
    if (found[axis]) return delta[i] + shift[axis];
    if (!axes[axis] || grid <= 0) return delta[i];
    onGrid = true;
    const edge = axis === 'y' ? box.min.y : (box.min[axis] + box.max[axis]) / 2;
    return Math.round((edge + delta[i]) / grid) * grid - edge;
  });
  return { delta: vec(result[0], result[1], result[2]), kind: matches === 3 ? 'corner' : matches === 2 ? 'edge' : matches === 1 ? 'face' : onGrid ? 'grid' : 'none' };
}

/** If a pipe end was dropped near a free end of another part, joins them exactly. */
export function snapToPort(project: Project, id: string, reach: number): Operation[] | null {
  const entity = findEntity(project, id);
  if (!entity || entity.locked) return null;
  let best: { distance: number; own: string; target: string; port: string } | null = null;
  for (const other of project.entities) {
    if (other.id === id || other.hidden) continue;
    for (const theirs of portsOf(other)) {
      const goal = place(theirs.position, other.position, other.rotation);
      const facing = new Vector3(...theirs.direction).applyQuaternion(toQuaternion(other.rotation));
      for (const mine of portsOf(entity)) {
        const at = place(mine.position, entity.position, entity.rotation);
        const distance = Math.hypot(at[0] - goal[0], at[1] - goal[1], at[2] - goal[2]);
        const mineFacing = new Vector3(...mine.direction).applyQuaternion(toQuaternion(entity.rotation));
        if (distance < (best?.distance ?? reach) && facing.dot(mineFacing) < 0.2) best = { distance, own: mine.name, target: other.id, port: theirs.name };
      }
    }
  }
  return best ? attachOps(project, id, best.target, best.own, best.port) : null;
}

export const snapAngle = (degrees: number, step: number, reach = 4): number => {
  const nearest = Math.round(degrees / step) * step;
  return Math.abs(nearest - degrees) <= reach ? nearest : degrees;
};
