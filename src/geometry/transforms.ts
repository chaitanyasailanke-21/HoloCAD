import { Quaternion, Vector3 } from 'three';
import { add, fromVector, scale, sub, toDegrees, toQuaternion, vec, place } from '../core/math3';
import { findEntity, newId, type Entity, type ParamValue, type Project, type Vec3 } from '../core/model';
import { OperationError, type Operation } from '../core/operations';
import { partDef } from '../parts/registry';
import { boundsOfMany, placementOf, portsOf, worldBounds } from './entityGeometry';

/** Pure functions that turn "move this" or "mirror that" into operations. */

/** The chosen entities plus everything attached to them, without locked ones. */
export function movable(project: Project, ids: Iterable<string>): Entity[] {
  const wanted = new Set(ids);
  for (let grew = true; grew;) {
    grew = false;
    for (const entity of project.entities) {
      if (entity.parent && wanted.has(entity.parent) && !wanted.has(entity.id)) {
        wanted.add(entity.id);
        grew = true;
      }
    }
  }
  return project.entities.filter((entity) => wanted.has(entity.id) && !entity.locked);
}

export function moveOps(project: Project, ids: Iterable<string>, delta: Vec3): Operation[] {
  const items = movable(project, ids);
  const moving = new Set(items.map((entity) => entity.id));
  const ops: Operation[] = [];
  for (const entity of items) {
    if (!entity.host) {
      ops.push({ type: 'UPDATE', id: entity.id, patch: { position: add(entity.position, delta) } });
      continue;
    }
    const wall = findEntity(project, entity.host);
    if (!wall || moving.has(wall.id)) continue; // It already follows its wall.
    // A door slides along its wall; a window can also move up and down.
    const local = new Vector3(...delta).applyQuaternion(toQuaternion(wall.rotation).invert());
    const reach = Math.max((Number(wall.params.length) - Number(entity.params.width)) / 2, 0);
    const params: Record<string, ParamValue> = { offset: Math.round(Math.min(reach, Math.max(-reach, Number(entity.params.offset) + local.x))) };
    if (entity.type === 'window') {
      const room = Math.max(Number(wall.params.height) - Number(entity.params.height), 0);
      params.sill = Math.round(Math.min(room, Math.max(0, Number(entity.params.sill) + local.y)));
    }
    ops.push({ type: 'SET_PARAMS', id: entity.id, params });
  }
  return ops;
}

const AXES = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) } as const;
export type AxisName = keyof typeof AXES;
export const axisVector = (axis: AxisName): Vector3 => AXES[axis];

export const turn = (axis: AxisName, degrees: number): Quaternion =>
  new Quaternion().setFromAxisAngle(AXES[axis], (degrees * Math.PI) / 180);

/** The part of a rotation that happens about one axis. */
function twist(q: Quaternion, axis: AxisName): Quaternion {
  const part = q[axis];
  const out = new Quaternion(axis === 'x' ? part : 0, axis === 'y' ? part : 0, axis === 'z' ? part : 0, q.w);
  return out.lengthSq() < 1e-9 ? new Quaternion() : out.normalize();
}

export function rotateOps(project: Project, ids: Iterable<string>, rotation: Quaternion, pivot: Vec3): Operation[] {
  const ops: Operation[] = [];
  for (const entity of movable(project, ids)) {
    if (entity.host) continue;
    const q = entity.axis === 'free' ? rotation : twist(rotation, entity.axis);
    const arm = new Vector3(...sub(entity.position, pivot)).applyQuaternion(q);
    ops.push({
      type: 'UPDATE', id: entity.id,
      patch: { position: add(pivot, fromVector(arm)), rotation: toDegrees(q.clone().multiply(toQuaternion(entity.rotation))) },
    });
  }
  return ops;
}

/** Length settings of one entity multiplied by a factor. Empty when it has a fixed real size. */
export function scaledParams(entity: Entity, factor: number, axis?: AxisName): Record<string, number> {
  const def = partDef(entity.type);
  if (!def || def.fixedSize) return {};
  if (entity.solid) return { scale: Number(entity.params.scale) * factor };
  const chosen = axis ? def.axes?.[axis] : undefined;
  if (axis && !chosen) return {};
  const result: Record<string, number> = {};
  for (const param of def.params) {
    if (param.key === 'offset' || (axis ? param.key !== chosen : param.kind !== 'length' && param.key !== 'module')) continue;
    const raw = Number(entity.params[param.key]) * factor;
    result[param.key] = Math.min(param.max ?? Infinity, Math.max(param.min ?? 0, Math.round(raw * 100) / 100));
  }
  return result;
}

export function scaleOps(project: Project, ids: Iterable<string>, factor: number, pivot: Vec3, axis?: AxisName): Operation[] {
  const ops: Operation[] = [];
  const items = movable(project, ids);
  const many = items.length > 1;
  for (const entity of items) {
    const params = scaledParams(entity, factor, axis);
    if (Object.keys(params).length > 0) ops.push({ type: 'SET_PARAMS', id: entity.id, params });
    if (many && !axis && !entity.host) {
      ops.push({ type: 'UPDATE', id: entity.id, patch: { position: add(pivot, scale(sub(entity.position, pivot), factor)) } });
    }
  }
  if (!ops.some((op) => op.type === 'SET_PARAMS')) {
    throw new OperationError(items.length ? 'Real components keep their real size, so they cannot be stretched.' : 'Nothing here can be resized.');
  }
  return ops;
}

/** Copies entities with fresh ids, keeping links between the copies. */
export function copyOps(project: Project, ids: Iterable<string>, change: (entity: Entity) => Partial<Entity>): { ops: Operation[]; ids: string[] } {
  const wanted = new Set(ids);
  for (const entity of project.entities) if (entity.host && wanted.has(entity.host)) wanted.add(entity.id);
  const items = project.entities.filter((entity) => wanted.has(entity.id));
  const fresh = new Map(items.map((entity) => [entity.id, newId()]));
  const groups = new Map<string, string>();
  const link = (id: string | null): string | null => (id === null ? null : (fresh.get(id) ?? id));
  const ops: Operation[] = items.map((entity) => {
    let group = entity.group;
    if (group) {
      if (!groups.has(group)) groups.set(group, newId('g'));
      group = groups.get(group)!;
    }
    return {
      type: 'ADD',
      entity: { ...entity, name: entity.name.replace(/ \d+$/, ''), locked: false, ...change(entity), id: fresh.get(entity.id)!, group, parent: link(entity.parent), host: link(entity.host) },
    };
  });
  for (const wire of project.wires) {
    const from = fresh.get(wire.from.entity);
    const to = fresh.get(wire.to.entity);
    if (from && to) ops.push({ type: 'CONNECT', from: { ...wire.from, entity: from }, to: { ...wire.to, entity: to }, color: wire.color });
  }
  return { ops, ids: [...fresh.values()] };
}

export function duplicateOps(project: Project, ids: Iterable<string>, gap = 10): { ops: Operation[]; ids: string[] } {
  const list = [...ids];
  const size = boundsOfMany(list, project).getSize(new Vector3());
  const shift = vec(size.x + gap, 0, 0);
  return copyOps(project, list, (entity) => (entity.host && !list.includes(entity.host)
    ? { params: { ...entity.params, offset: Number(entity.params.offset) + Number(entity.params.width) + 100 } }
    : { position: add(entity.position, shift) }));
}

/** A mirror image across a plane through the selection's centre or edge. */
export function mirrorOps(project: Project, ids: Iterable<string>, axis: AxisName): { ops: Operation[]; ids: string[] } {
  const list = [...ids].filter((id) => !findEntity(project, id)?.host);
  const box = boundsOfMany(list, project);
  const plane = box.max[axis] + 10;
  const flip = (v: Vec3): Vec3 => vec(axis === 'x' ? 2 * plane - v[0] : v[0], axis === 'y' ? 2 * plane - v[1] : v[1], axis === 'z' ? 2 * plane - v[2] : v[2]);
  return copyOps(project, list, (entity) => {
    // Reflecting R gives S·R·S; the local X flip then absorbs the change of handedness.
    const q = toQuaternion(entity.rotation);
    const mirrored = new Quaternion(axis === 'x' ? q.x : -q.x, axis === 'y' ? q.y : -q.y, axis === 'z' ? q.z : -q.z, q.w);
    if (axis === 'y') mirrored.multiply(turn('z', 180));
    if (axis === 'z') mirrored.multiply(turn('y', 180));
    return { position: flip(entity.position), rotation: toDegrees(mirrored), mirrored: !entity.mirrored };
  });
}

export function linearArrayOps(project: Project, ids: Iterable<string>, count: number, step: Vec3): { ops: Operation[]; ids: string[] } {
  const all = { ops: [] as Operation[], ids: [] as string[] };
  for (let i = 1; i < count; i++) {
    const copy = copyOps(project, ids, (entity) => ({ position: add(entity.position, scale(step, i)) }));
    all.ops.push(...copy.ops);
    all.ids.push(...copy.ids);
  }
  return all;
}

export function circularArrayOps(project: Project, ids: Iterable<string>, count: number, axis: AxisName, pivot: Vec3): { ops: Operation[]; ids: string[] } {
  const all = { ops: [] as Operation[], ids: [] as string[] };
  for (let i = 1; i < count; i++) {
    const q = turn(axis, (360 * i) / count);
    const copy = copyOps(project, ids, (entity) => ({
      position: add(pivot, fromVector(new Vector3(...sub(entity.position, pivot)).applyQuaternion(q))),
      rotation: toDegrees(q.clone().multiply(toQuaternion(entity.rotation))),
    }));
    all.ops.push(...copy.ops);
    all.ids.push(...copy.ids);
  }
  return all;
}

export type AlignEdge = 'min' | 'center' | 'max';

/** Lines everything up with the first chosen entity. */
export function alignOps(project: Project, ids: readonly string[], axis: AxisName, edge: AlignEdge): Operation[] {
  const [first, ...rest] = ids.map((id) => findEntity(project, id)).filter((entity): entity is Entity => !!entity);
  if (!first || rest.length === 0) throw new OperationError('Select at least two parts to align.');
  const at = (entity: Entity): number => {
    const box = worldBounds(entity, project);
    return edge === 'min' ? box.min[axis] : edge === 'max' ? box.max[axis] : (box.min[axis] + box.max[axis]) / 2;
  };
  const target = at(first);
  return rest.flatMap((entity) => {
    const shift = target - at(entity);
    return moveOps(project, [entity.id], vec(axis === 'x' ? shift : 0, axis === 'y' ? shift : 0, axis === 'z' ? shift : 0));
  });
}

/** Moves and turns `id` so its port meets a port on `target` face to face. */
export function attachOps(project: Project, id: string, targetId: string, portName?: string, targetPort?: string): Operation[] {
  const entity = findEntity(project, id);
  const target = findEntity(project, targetId);
  if (!entity || !target) throw new OperationError('Choose two parts to connect.');
  const mine = portsOf(entity);
  const theirs = portsOf(target);
  if (!mine.length || !theirs.length) throw new OperationError('Only parts with pipe ends or outlets can be connected this way.');
  const at = placementOf(target, project);
  const world = (port: { position: Vec3; direction: Vec3 }, e: { position: Vec3; rotation: Vec3 }) => ({
    point: place(port.position, e.position, e.rotation), direction: new Vector3(...port.direction).applyQuaternion(toQuaternion(e.rotation)),
  });
  const goal = theirs.find((port) => port.name === targetPort) ??
    theirs.reduce((best, port) => (gap(world(port, at).point, entity.position) < gap(world(best, at).point, entity.position) ? port : best));
  const end = world(goal, at);
  const own = mine.find((port) => port.name === portName) ??
    mine.reduce((best, port) => (gap(world(port, entity).point, end.point) < gap(world(best, entity).point, end.point) ? port : best));
  const now = world(own, entity);
  const q = new Quaternion().setFromUnitVectors(now.direction.normalize(), end.direction.clone().normalize().negate());
  const rotation = q.multiply(toQuaternion(entity.rotation));
  const shifted = new Vector3(...own.position).applyQuaternion(rotation);
  return [{ type: 'UPDATE', id, patch: { rotation: toDegrees(rotation), position: sub(end.point, fromVector(shifted)) } }];
}

const gap = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Height that puts an entity on the floor. */
export function restingHeight(entity: Entity, project: Project, elevation = 0): number {
  const box = worldBounds({ ...entity, position: [0, 0, 0] }, project);
  return vec(0, elevation - box.min.y, 0)[1];
}
