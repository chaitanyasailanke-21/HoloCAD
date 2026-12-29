/** The project as plain data. Nothing here knows about the screen or 3D graphics. */

export type Vec3 = readonly [number, number, number];
export type ParamValue = number | string | boolean;
export type Params = Readonly<Record<string, ParamValue>>;
export type WorkspaceId = 'machine' | 'electronics' | 'architecture';
export type UnitId = 'mm' | 'cm' | 'm' | 'in';
export type RotationAxis = 'free' | 'x' | 'y' | 'z';

/** A triangle mesh in millimetres, produced by joining or cutting parts. */
export interface SolidMesh {
  readonly positions: readonly number[];
  readonly indices: readonly number[];
}

export interface Entity {
  readonly id: string;
  /** Which part definition builds it, such as "bolt" or "esp32-cam". */
  readonly type: string;
  readonly name: string;
  readonly params: Params;
  /** Millimetres. */
  readonly position: Vec3;
  /** Degrees, applied in X, Y, Z order. */
  readonly rotation: Vec3;
  readonly material: string | null;
  readonly hidden: boolean;
  readonly locked: boolean;
  readonly mirrored: boolean;
  /** Rotational constraint: it may only turn about this axis. */
  readonly axis: RotationAxis;
  readonly group: string | null;
  /** Moves together with this entity. */
  readonly parent: string | null;
  /** Doors and windows: the wall they are cut into. */
  readonly host: string | null;
  readonly floor: number;
  readonly solid: SolidMesh | null;
  readonly notes: string;
}

export interface PinRef {
  readonly entity: string;
  readonly pin: string;
}

export interface Wire {
  readonly id: string;
  readonly from: PinRef;
  readonly to: PinRef;
  readonly color: string;
}

export interface Floor {
  readonly name: string;
  /** Height of this floor above the ground, in mm. */
  readonly elevation: number;
}

export const SCHEMA_VERSION = 2;

export interface Project {
  readonly schema: typeof SCHEMA_VERSION;
  readonly id: string;
  readonly name: string;
  readonly template: string | null;
  readonly units: UnitId;
  readonly workspace: WorkspaceId;
  readonly created: number;
  readonly modified: number;
  readonly entities: readonly Entity[];
  readonly wires: readonly Wire[];
  readonly floors: readonly Floor[];
  readonly notes: string;
}

let counter = 0;
export function newId(prefix = 'e'): string {
  counter = (counter + 1) % 1679616;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36).padStart(4, '0')}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function createProject(name = 'Untitled project', workspace: WorkspaceId = 'machine'): Project {
  const now = Date.now();
  return {
    schema: SCHEMA_VERSION, id: newId('p'), name, template: null, units: 'mm', workspace,
    created: now, modified: now, entities: [], wires: [], floors: [{ name: 'Ground floor', elevation: 0 }], notes: '',
  };
}

const indexes = new WeakMap<readonly Entity[], Map<string, Entity>>();

/** Looks up an entity by id. The index is built once per version of the list. */
export function findEntity(project: Project, id: string): Entity | undefined {
  let index = indexes.get(project.entities);
  if (!index) {
    index = new Map(project.entities.map((entity) => [entity.id, entity]));
    indexes.set(project.entities, index);
  }
  return index.get(id);
}

export const samePin = (a: PinRef, b: PinRef): boolean => a.entity === b.entity && a.pin === b.pin;
