import { partDef, resolveParams, validateParams } from '../parts/registry';
import {
  findEntity, newId, samePin, type Entity, type Floor, type Params, type PinRef, type Project, type UnitId,
  type Wire, type WorkspaceId,
} from './model';

/** Fields of an entity that may be changed directly. */
export type EntityPatch = Partial<Omit<Entity, 'id' | 'type' | 'params' | 'solid'>>;

/**
 * Every possible change to a project. The mouse, hands, voice and assistant can only
 * act through these, so everything is validated and everything can be undone.
 */
export type Operation =
  | { readonly type: 'ADD'; readonly entity: Partial<Entity> & { readonly type: string } }
  | { readonly type: 'REMOVE'; readonly ids: readonly string[] }
  | { readonly type: 'UPDATE'; readonly id: string; readonly patch: EntityPatch }
  | { readonly type: 'SET_PARAMS'; readonly id: string; readonly params: Params }
  | { readonly type: 'CONNECT'; readonly from: PinRef; readonly to: PinRef; readonly color?: string; readonly id?: string }
  | { readonly type: 'DISCONNECT'; readonly wires: readonly string[] }
  | { readonly type: 'COLOR_WIRE'; readonly id: string; readonly color: string }
  | { readonly type: 'SET_PROJECT'; readonly patch: { name?: string; units?: UnitId; workspace?: WorkspaceId; notes?: string; floors?: readonly Floor[] } };

/** A refused operation. The message is written for the user. */
export class OperationError extends Error {}

const refuse = (message: string): never => {
  throw new OperationError(message);
};

const allFinite = (values: readonly number[]): boolean => values.length === 3 && values.every(Number.isFinite);

function uniqueName(project: Project, base: string): string {
  const names = new Set(project.entities.map((entity) => entity.name));
  if (!names.has(base)) return base;
  let n = 2;
  while (names.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

export function makeEntity(project: Project, seed: Partial<Entity> & { readonly type: string }): Entity {
  const def = partDef(seed.type) ?? refuse(`There is no part called "${seed.type}".`);
  const params = resolveParams(def, seed.params ?? {});
  const problem = validateParams(def, params);
  if (problem) refuse(`${def.name}: ${problem}`);
  return {
    id: seed.id ?? newId(), type: def.type, name: uniqueName(project, seed.name?.trim() || def.name), params,
    position: seed.position ?? [0, 0, 0], rotation: seed.rotation ?? [0, 0, 0],
    material: seed.material ?? def.material ?? null,
    hidden: seed.hidden ?? false, locked: seed.locked ?? false, mirrored: seed.mirrored ?? false,
    axis: seed.axis ?? 'free', group: seed.group ?? null, parent: seed.parent ?? null, host: seed.host ?? null,
    floor: seed.floor ?? 0, solid: seed.solid ?? null, notes: seed.notes ?? '',
  };
}

const replace = (project: Project, id: string, next: Entity): Project => ({
  ...project, entities: project.entities.map((entity) => (entity.id === id ? next : entity)),
});

function requireEntity(project: Project, id: string): Entity {
  return findEntity(project, id) ?? refuse('That part is no longer in the project.');
}

function checkPin(project: Project, ref: PinRef): void {
  const entity = requireEntity(project, ref.entity);
  const def = partDef(entity.type);
  if (!def?.pins?.(entity.params).some((pin) => pin.name === ref.pin)) {
    refuse(`${entity.name} has no pin called ${ref.pin}.`);
  }
}

/** Moving a locked part is refused; only the lock and visibility can change. */
function checkLock(entity: Entity, patch: EntityPatch): void {
  if (!entity.locked || patch.locked === false) return;
  if (Object.keys(patch).some((key) => key !== 'hidden' && key !== 'locked' && key !== 'group' && key !== 'notes')) {
    refuse(`${entity.name} is locked. Unlock it first.`);
  }
}

function isDescendant(project: Project, id: string, ancestor: string): boolean {
  let current: string | null = id;
  for (let i = 0; current && i < 100; i++) {
    if (current === ancestor) return true;
    current = findEntity(project, current)?.parent ?? null;
  }
  return false;
}

/** Returns the project after one operation. The original is never modified. */
export function reduce(project: Project, op: Operation): Project {
  switch (op.type) {
    case 'ADD': {
      const entity = makeEntity(project, op.entity);
      if (findEntity(project, entity.id)) refuse('A part with this id already exists.');
      if (!allFinite(entity.position) || !allFinite(entity.rotation)) refuse('The position is not a valid number.');
      if (entity.host && !findEntity(project, entity.host)) refuse('The wall for this opening is missing.');
      return { ...project, entities: [...project.entities, entity] };
    }
    case 'REMOVE': {
      const gone = new Set(op.ids);
      for (const id of op.ids) {
        const entity = requireEntity(project, id);
        if (entity.locked) refuse(`${entity.name} is locked. Unlock it first.`);
      }
      // Doors and windows cannot exist without their wall.
      for (const entity of project.entities) if (entity.host && gone.has(entity.host)) gone.add(entity.id);
      return {
        ...project,
        entities: project.entities.filter((e) => !gone.has(e.id))
          .map((e) => (e.parent && gone.has(e.parent) ? { ...e, parent: null } : e)),
        wires: project.wires.filter((wire) => !gone.has(wire.from.entity) && !gone.has(wire.to.entity)),
      };
    }
    case 'UPDATE': {
      const entity = requireEntity(project, op.id);
      checkLock(entity, op.patch);
      if (op.patch.position && !allFinite(op.patch.position)) refuse('The position is not a valid number.');
      if (op.patch.rotation && !allFinite(op.patch.rotation)) refuse('The rotation is not a valid number.');
      if (op.patch.name !== undefined && !op.patch.name.trim()) refuse('A name cannot be empty.');
      if (op.patch.parent && isDescendant(project, op.patch.parent, op.id)) refuse('A part cannot be attached to itself.');
      return replace(project, op.id, { ...entity, ...op.patch });
    }
    case 'SET_PARAMS': {
      const entity = requireEntity(project, op.id);
      if (entity.locked) refuse(`${entity.name} is locked. Unlock it first.`);
      const def = partDef(entity.type) ?? refuse('Unknown part type.');
      const unknown = Object.keys(op.params).find((key) => !def.params.some((param) => param.key === key));
      if (unknown) refuse(`${entity.name} has no setting called "${unknown}".`);
      const params = resolveParams(def, { ...entity.params, ...op.params });
      const problem = validateParams(def, params);
      if (problem) refuse(`${entity.name}: ${problem}`);
      const next = replace(project, op.id, { ...entity, params });
      if (!def.pins) return next;
      // A change of variant can remove pins; wires to them must go too.
      const pins = new Set(def.pins(params).map((pin) => pin.name));
      const valid = (ref: PinRef): boolean => ref.entity !== op.id || pins.has(ref.pin);
      return { ...next, wires: next.wires.filter((wire) => valid(wire.from) && valid(wire.to)) };
    }
    case 'CONNECT': {
      checkPin(project, op.from);
      checkPin(project, op.to);
      if (samePin(op.from, op.to)) refuse('A wire needs two different pins.');
      const exists = project.wires.some((wire) =>
        (samePin(wire.from, op.from) && samePin(wire.to, op.to)) || (samePin(wire.from, op.to) && samePin(wire.to, op.from)));
      if (exists) refuse('These two pins are already connected.');
      const wire: Wire = { id: op.id ?? newId('w'), from: op.from, to: op.to, color: op.color ?? '#3fd8ff' };
      return { ...project, wires: [...project.wires, wire] };
    }
    case 'DISCONNECT': {
      const gone = new Set(op.wires);
      return { ...project, wires: project.wires.filter((wire) => !gone.has(wire.id)) };
    }
    case 'COLOR_WIRE':
      return { ...project, wires: project.wires.map((wire) => (wire.id === op.id ? { ...wire, color: op.color } : wire)) };
    case 'SET_PROJECT':
      if (op.patch.name !== undefined && !op.patch.name.trim()) refuse('A project name cannot be empty.');
      return { ...project, ...op.patch };
  }
}

export const reduceAll = (project: Project, ops: readonly Operation[]): Project => ops.reduce(reduce, project);
