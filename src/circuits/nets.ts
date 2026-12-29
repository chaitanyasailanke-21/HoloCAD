import { findEntity, type Entity, type PinRef, type Project } from '../core/model';
import { pinsOf } from '../geometry/entityGeometry';
import { partDef } from '../parts/registry';
import type { PinDef } from '../parts/types';

export interface NetPin {
  readonly entity: Entity;
  readonly pin: PinDef;
  readonly key: string;
}

export interface Net {
  readonly name: string;
  readonly pins: readonly NetPin[];
  readonly wires: readonly string[];
  /** Highest voltage of any supply on this net, if there is one. */
  readonly supply: number | null;
  readonly ground: boolean;
}

export interface Circuit {
  readonly nets: readonly Net[];
  readonly refs: ReadonlyMap<string, string>;
  /** Electrical parts in the project, wired or not. */
  readonly parts: readonly Entity[];
  netOf(entity: string, pin: string): Net | undefined;
}

export const pinKey = (entity: string, pin: string): string => `${entity}|${pin}`;

/** R1, C2, U3... in the order the parts were added. */
export function referenceNames(project: Project): Map<string, string> {
  const counts = new Map<string, number>();
  const refs = new Map<string, string>();
  for (const entity of project.entities) {
    const def = partDef(entity.type);
    if (!def?.pins) continue;
    const prefix = def.prefix ?? 'X';
    const next = (counts.get(prefix) ?? 0) + 1;
    counts.set(prefix, next);
    refs.set(entity.id, `${prefix}${next}`);
  }
  return refs;
}

const cache = new WeakMap<Project, Circuit>();

/** Joins every pin that is electrically the same point, including breadboard strips. */
export function analyse(project: Project): Circuit {
  const known = cache.get(project);
  if (known) return known;

  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parent.get(root) !== root) root = parent.get(root)!;
    for (let k = key; k !== root;) {
      const next = parent.get(k)!;
      parent.set(k, root);
      k = next;
    }
    return root;
  };
  const join = (a: string, b: string): void => void parent.set(find(a), find(b));

  const parts = project.entities.filter((entity) => partDef(entity.type)?.pins);
  const pins = new Map<string, NetPin>();
  for (const entity of parts) {
    const inside = new Map<string, string>();
    for (const pin of pinsOf(entity)) {
      const key = pinKey(entity.id, pin.name);
      pins.set(key, { entity, pin, key });
      parent.set(key, key);
      if (pin.internal === undefined) continue;
      const mate = inside.get(pin.internal);
      if (mate) join(key, mate);
      else inside.set(pin.internal, key);
    }
    // Ground pins of one board are the same metal; so are equal-voltage supply pins.
    const same = new Map<string, string>();
    if (partDef(entity.type)?.category === 'Boards' && entity.type !== 'breadboard') {
      for (const pin of pinsOf(entity)) {
        const id = pin.kind === 'ground' ? 'gnd' : /^(5V|3V3)(_\d+)?$/.test(pin.name) ? pin.name.replace(/_\d+$/, '') : null;
        if (!id) continue;
        const key = pinKey(entity.id, pin.name);
        if (same.has(id)) join(key, same.get(id)!);
        else same.set(id, key);
      }
    }
  }
  const wired = new Set<string>();
  for (const wire of project.wires) {
    const a = pinKey(wire.from.entity, wire.from.pin);
    const b = pinKey(wire.to.entity, wire.to.pin);
    if (!pins.has(a) || !pins.has(b)) continue;
    join(a, b);
    wired.add(a).add(b);
  }

  const groups = new Map<string, NetPin[]>();
  for (const pin of pins.values()) {
    const root = find(pin.key);
    const list = groups.get(root);
    if (list) list.push(pin);
    else groups.set(root, [pin]);
  }
  const refs = referenceNames(project);
  const names = new Set<string>();
  const unique = (base: string): string => {
    let name = base;
    for (let i = 2; names.has(name); i++) name = `${base}_${i}`;
    names.add(name);
    return name;
  };
  const nets: Net[] = [];
  const byPin = new Map<string, Net>();
  for (const [root, list] of groups) {
    if (!list.some((pin) => wired.has(pin.key))) continue;
    const supplies = list.filter((p) => p.pin.kind === 'power-out').map((p) => p.pin.volts ?? 0);
    const supply = supplies.length ? Math.max(...supplies) : null;
    const ground = list.some((p) => p.pin.kind === 'ground');
    const first = list.find((p) => p.pin.kind === 'io' || p.pin.kind === 'output') ?? list.find((p) => p.entity.type !== 'breadboard') ?? list[0];
    const name = unique(ground ? 'GND' : supply !== null ? `+${supply}V` : `${refs.get(first.entity.id)}_${first.pin.name}`);
    const wires = project.wires.filter((wire) => find(pinKey(wire.from.entity, wire.from.pin)) === root).map((wire) => wire.id);
    const net: Net = { name, pins: list, wires, supply, ground };
    nets.push(net);
    for (const pin of list) byPin.set(pin.key, net);
  }
  const circuit: Circuit = { nets, refs, parts, netOf: (entity, pin) => byPin.get(pinKey(entity, pin)) };
  cache.set(project, circuit);
  return circuit;
}

export function describePin(project: Project, ref: PinRef): string {
  return `${findEntity(project, ref.entity)?.name ?? 'missing part'} ${ref.pin}`;
}
