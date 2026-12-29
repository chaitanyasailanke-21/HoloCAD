import { createProject, SCHEMA_VERSION, type Entity, type Floor, type Project, type RotationAxis, type SolidMesh, type Vec3, type Wire } from '../core/model';
import { reduce } from '../core/operations';

type Loose = Record<string, unknown>;

/** Turns older files into the current shape, one version at a time. */
const MIGRATIONS: Record<number, (old: Loose) => Loose> = {
  // Version 1 called entities "parts" and had no floors, groups or walls.
  1: (old) => ({ ...old, schema: 2, entities: old.entities ?? old.parts ?? [], wires: old.wires ?? [], floors: old.floors ?? [{ name: 'Ground floor', elevation: 0 }] }),
};

const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, fallback = '', limit = 5000): string => (typeof value === 'string' ? value.slice(0, limit) : fallback);
const flag = (value: unknown): boolean => value === true;
const link = (value: unknown): string | null => (typeof value === 'string' && value ? value.slice(0, 80) : null);
const vec3 = (value: unknown): Vec3 => (Array.isArray(value) && value.length === 3 && value.every(Number.isFinite) ? (value as unknown as Vec3) : [0, 0, 0]);
const oneOf = <T extends string>(value: unknown, choices: readonly T[], fallback: T): T => (choices.includes(value as T) ? (value as T) : fallback);

function solidMesh(value: unknown): SolidMesh | null {
  if (!isObject(value) || !Array.isArray(value.positions) || !Array.isArray(value.indices)) return null;
  const { positions, indices } = value as { positions: number[]; indices: number[] };
  const corners = positions.length / 3;
  const ok = positions.length % 3 === 0 && indices.length % 3 === 0 && indices.length > 0 && positions.every(Number.isFinite) &&
    indices.every((i) => Number.isInteger(i) && i >= 0 && i < corners);
  return ok ? { positions, indices } : null;
}

export interface Opened { readonly project: Project; readonly warnings: readonly string[] }

/**
 * Checks a saved or imported project piece by piece. A damaged part is skipped and
 * reported, so one bad value never costs the whole project.
 */
export function openProject(input: unknown): Opened {
  if (!isObject(input)) throw new Error('This is not a HoloCAD project file.');
  let data = input;
  let version = Number(data.schema);
  if (!Number.isInteger(version) || version < 1) throw new Error('This is not a HoloCAD project file.');
  if (version > SCHEMA_VERSION) throw new Error('This project was made with a newer version of HoloCAD.');
  for (; version < SCHEMA_VERSION; version++) data = MIGRATIONS[version](data);
  if (!Array.isArray(data.entities)) throw new Error('The project file has no parts list.');

  const warnings: string[] = [];
  const blank = createProject();
  const floors = (Array.isArray(data.floors) ? data.floors : []).filter(isObject)
    .map((floor): Floor => ({ name: text(floor.name, 'Floor', 60), elevation: Number(floor.elevation) || 0 }));
  let project: Project = {
    ...blank, id: link(data.id) ?? blank.id, name: text(data.name, 'Untitled project', 120) || 'Untitled project', template: link(data.template),
    units: oneOf(data.units, ['mm', 'cm', 'm', 'in'], 'mm'), workspace: oneOf(data.workspace, ['machine', 'electronics', 'architecture'], 'machine'),
    created: Number(data.created) || blank.created, modified: Number(data.modified) || blank.modified,
    floors: floors.length ? floors : blank.floors, notes: text(data.notes),
  };

  const seeds = data.entities.filter(isObject);
  // Walls first, so doors and windows find their wall.
  const ordered = [...seeds.filter((seed) => !seed.host), ...seeds.filter((seed) => seed.host)];
  const names = new Map<string, string>();
  for (const seed of ordered) {
    try {
      const solid = solidMesh(seed.solid);
      if (seed.type === 'solid' && !solid) throw new Error('its shape is damaged');
      const entity: Partial<Entity> & { type: string } = {
        id: link(seed.id) ?? undefined, type: text(seed.type), name: text(seed.name, '', 120), params: isObject(seed.params) ? (seed.params as Entity['params']) : {},
        position: vec3(seed.position), rotation: vec3(seed.rotation), material: link(seed.material), hidden: flag(seed.hidden), locked: flag(seed.locked),
        mirrored: flag(seed.mirrored), axis: oneOf<RotationAxis>(seed.axis, ['free', 'x', 'y', 'z'], 'free'), group: link(seed.group), parent: null,
        host: link(seed.host), floor: Math.max(0, Math.trunc(Number(seed.floor)) || 0), solid, notes: text(seed.notes),
      };
      project = reduce(project, { type: 'ADD', entity });
      const parent = link(seed.parent);
      if (parent) names.set(project.entities[project.entities.length - 1].id, parent);
    } catch (error) {
      warnings.push(`Skipped "${text(seed.name, text(seed.type, 'a part'))}": ${error instanceof Error ? error.message : error}`);
    }
  }
  for (const [id, parent] of names) {
    if (!project.entities.some((entity) => entity.id === parent)) continue;
    try {
      const locked = project.entities.find((entity) => entity.id === id)!.locked;
      if (locked) project = reduce(project, { type: 'UPDATE', id, patch: { locked: false } });
      project = reduce(project, { type: 'UPDATE', id, patch: { parent, locked } });
    } catch {
      warnings.push('Removed a link between two parts that attached to each other.');
    }
  }
  for (const wire of (Array.isArray(data.wires) ? data.wires : []).filter(isObject) as unknown as Wire[]) {
    try {
      const color = /^#[0-9a-f]{6}$/i.test(wire.color) ? wire.color : undefined;
      project = reduce(project, {
        type: 'CONNECT', id: link(wire.id) ?? undefined, color,
        from: { entity: text(wire.from?.entity), pin: text(wire.from?.pin) }, to: { entity: text(wire.to?.entity), pin: text(wire.to?.pin) },
      });
    } catch (error) {
      warnings.push(`Skipped a wire: ${error instanceof Error ? error.message : error}`);
    }
  }
  return { project, warnings };
}

export const serialize = (project: Project): string => JSON.stringify(project);

export function parseProjectFile(content: string): Opened {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    throw new Error('This file is not readable as a project. It may be damaged.');
  }
  return openProject(data);
}
