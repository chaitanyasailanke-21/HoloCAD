import * as THREE from 'three';
import { add, fromVector } from '../core/math3';
import { findEntity, newId, type Entity, type Params, type PinRef, type Project, type UnitId, type Vec3, type WorkspaceId } from '../core/model';
import { makeEntity, OperationError, reduce, reduceAll, type EntityPatch, type Operation } from '../core/operations';
import type { ProjectStore } from '../core/store';
import { simulate, type SimulationResult } from '../circuits/spice';
import { boundsOf, boundsOfMany, placementOf, worldBounds } from '../geometry/entityGeometry';
import { combine, type BooleanKind } from '../geometry/kernel';
import { holeLayout } from '../geometry/shapes';
import {
  alignOps, attachOps, circularArrayOps, duplicateOps, linearArrayOps, mirrorOps, moveOps, movable, restingHeight, rotateOps, scaleOps, turn,
  type AlignEdge, type AxisName,
} from '../geometry/transforms';
import { partDef } from '../parts/registry';
import type { EntityLayer } from '../scene/entityLayer';
import type { ViewName, Viewport } from '../scene/viewport';
import type { WireLayer } from '../scene/wireLayer';
import { VISUAL, type VisualMode } from '../visual';
import type { Builder } from '../projects/builder';

export interface StudioView {
  mode: VisualMode;
  explode: number;
  section: { on: boolean; axis: AxisName; at: number };
}
export interface Simulation { readonly project: Project; readonly result: SimulationResult | null; readonly problem: string }
export type Say = (text: string, kind?: 'info' | 'warn') => void;

const WIRE_COLORS = ['#3fd8ff', '#e3bf2f', '#5ec27a', '#5aa2ff', '#d98cff', '#ff9a5c'];

/**
 * Everything a person can do to a project. Buttons, keys, hands and voice all call
 * these, so each action behaves the same however it is started.
 */
export class Studio {
  readonly view: StudioView = { mode: 'hologram', explode: 0, section: { on: false, axis: 'z', at: 0.5 } };
  /** The storey that new walls and rooms are placed on. */
  floor = 0;
  /** The last simulator run. It only describes the project it was run on. */
  simulation: Simulation | null = null;
  readonly onSimulation = new Set<() => void>();
  onView: (() => void) | null = null;
  confirm: (question: string, action: string) => Promise<boolean> = () => Promise.resolve(false);

  constructor(
    readonly store: ProjectStore,
    readonly viewport: Viewport,
    readonly layer: EntityLayer,
    readonly wires: WireLayer,
    readonly say: Say,
  ) {
    viewport.renderer.localClippingEnabled = true;
    store.onProject(() => this.view.section.on && this.placeSection());
  }

  get project(): Project {
    return this.store.project;
  }

  /** Runs one undoable change. Refusals become a message, never a crash. */
  act(label: string, make: (project: Project) => readonly Operation[], select?: readonly string[]): boolean {
    try {
      const ops = make(this.store.committed);
      if (ops.length === 0) return false;
      this.store.run(label, ops);
      if (select) this.store.select(select);
      return true;
    } catch (error) {
      if (!(error instanceof OperationError)) throw error;
      this.say(error.message, 'warn');
      return false;
    }
  }

  /** Solves the circuit with ngspice. Rejects with a plain reason when it cannot. */
  async simulate(pinsHigh = true): Promise<SimulationResult> {
    const { project } = this;
    try {
      const result = await simulate(project, pinsHigh);
      this.simulation = { project, result, problem: '' };
      return result;
    } catch (error) {
      this.simulation = { project, result: null, problem: error instanceof Error ? error.message : String(error) };
      throw error;
    } finally {
      for (const listener of this.onSimulation) listener();
    }
  }

  private chosen(ids?: readonly string[]): string[] {
    const picked = ids ?? [...this.store.selection];
    if (picked.length === 0) this.say('Select a part first.', 'warn');
    return [...picked];
  }

  private nameOf(ids: readonly string[]): string {
    return ids.length === 1 ? findEntity(this.project, ids[0])?.name ?? 'part' : `${ids.length} parts`;
  }

  // Adding ------------------------------------------------------------------

  /** Adds library parts in free space near the middle of the view. Returns the new ids. */
  addPart(type: string, params: Params = {}, options: { count?: number; material?: string | null; at?: Vec3 } = {}): string[] {
    const def = partDef(type);
    if (!def) {
      this.say(`There is no part called "${type}".`, 'warn');
      return [];
    }
    const ids: string[] = [];
    const count = options.count ?? 1;
    const ok = this.act(count > 1 ? `Add ${count} x ${def.name}` : `Add ${def.name}`, (base) => {
      const ops: Operation[] = [];
      let project = base;
      for (let i = 0; i < count; i++) {
        const id = newId();
        const seed = { id, type, params, material: options.material ?? null, floor: this.floorFor(type) };
        const op: Operation = type === 'door' || type === 'window' ? this.openingOp(project, seed) : { type: 'ADD', entity: { ...seed, position: options.at ?? this.freeSpot(project, seed) } };
        project = reduce(project, op);
        ops.push(op);
        ids.push(id);
      }
      return ops;
    });
    if (!ok) return [];
    this.store.select(ids);
    this.bringIntoView(ids);
    return ids;
  }

  private floorFor(type: string): number {
    return partDef(type)?.category === 'Industrial' || this.project.workspace !== 'architecture' ? 0 : this.floor;
  }

  get elevation(): number {
    return this.project.floors[this.floor]?.elevation ?? 0;
  }

  /** Doors and windows go into the selected wall, or the wall nearest to the view centre. */
  private openingOp(project: Project, seed: Partial<Entity> & { type: string }): Operation {
    const walls = project.entities.filter((entity) => entity.type === 'wall' && entity.floor === this.floor);
    const target = this.viewport.controls.target;
    const host = walls.find((wall) => this.store.selection.has(wall.id))
      ?? walls.sort((a, b) => new THREE.Vector3(...a.position).distanceTo(target) - new THREE.Vector3(...b.position).distanceTo(target))[0];
    if (!host) throw new OperationError('Add a wall first. Doors and windows are cut into a wall.');
    const params = makeEntity(project, { ...seed, host: host.id }).params;
    const width = Number(params.width);
    const length = Number(host.params.length);
    const taken = project.entities.filter((entity) => entity.host === host.id).map((entity) => [Number(entity.params.offset), Number(entity.params.width)]);
    const limit = (length - width) / 2 - 50;
    let offset = Number(seed.params?.offset ?? NaN);
    if (!Number.isFinite(offset)) {
      offset = 0;
      for (let step = 0; step <= limit; step += 50) {
        const free = [step, -step].find((x) => taken.every(([at, w]) => Math.abs(at - x) > (w + width) / 2 + 60));
        if (free !== undefined) {
          offset = free;
          break;
        }
      }
    }
    return { type: 'ADD', entity: { ...seed, host: host.id, floor: host.floor, params: { ...seed.params, offset } } };
  }

  /** The nearest place to the view centre where the part touches nothing. */
  freeSpot(project: Project, seed: Partial<Entity> & { type: string }): Vec3 {
    const trial = reduce(project, { type: 'ADD', entity: { ...seed, id: 'trial', position: [0, 0, 0] } });
    const entity = findEntity(trial, 'trial')!;
    const y = restingHeight(entity, trial, project.floors[seed.floor ?? 0]?.elevation ?? 0);
    const own = boundsOf(entity, trial);
    const size = own.getSize(new THREE.Vector3());
    const { target } = this.viewport.controls;
    const step = Math.max(size.x, size.z) * 0.6 + 4;
    const ignore = new Set(['floor', 'flat-roof', 'gable-roof', 'enclosure']);
    const others = project.entities.filter((other) => !ignore.has(other.type) && other.floor === (seed.floor ?? 0)).map((other) => worldBounds(other, project, new THREE.Box3()));
    const box = new THREE.Box3();
    const round = this.project.workspace === 'architecture' ? 50 : 1;
    const cx = Math.round(target.x / round) * round;
    const cz = Math.round(target.z / round) * round;
    for (let ring = 0; ring < 14; ring++) {
      const places = Math.max(1, ring * 6);
      for (let i = 0; i < places; i++) {
        const angle = (i / places) * Math.PI * 2;
        const x = cx + Math.round(Math.cos(angle) * ring * step);
        const z = cz + Math.round(Math.sin(angle) * ring * step);
        box.copy(own).translate(new THREE.Vector3(x, y, z)).expandByScalar(1);
        if (!others.some((other) => other.intersectsBox(box))) return [x, y, z];
      }
    }
    return [cx, y, cz];
  }

  /** Moves the camera only if the new parts are outside the picture or tiny in it. */
  private bringIntoView(ids: readonly string[]): void {
    const box = boundsOfMany(ids, this.project);
    if (box.isEmpty()) return;
    const at = new THREE.Vector2();
    const seen = this.viewport.toScreen(box.getCenter(new THREE.Vector3()), at) && at.x > 0.2 && at.x < 0.8 && at.y > 0.1 && at.y < 0.9;
    const pixels = box.getSize(new THREE.Vector3()).length() / this.viewport.mmPerPixel;
    if (!seen || pixels < 24 || pixels > this.viewport.height * 1.6) this.viewport.focus(box);
  }

  addWall(from: { x: number; z: number }, to: { x: number; z: number }, height = 2700): string {
    const id = newId();
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const angle = (-Math.atan2(to.z - from.z, to.x - from.x) * 180) / Math.PI;
    this.act('Add wall', () => [{
      type: 'ADD',
      entity: { id, type: 'wall', params: { length, height }, position: [(from.x + to.x) / 2, this.elevation + height / 2, (from.z + to.z) / 2], rotation: [0, angle, 0], floor: this.floor },
    }], [id]);
    return id;
  }

  /** Turns drawn corners into a solid that can be edited later. */
  addOutline(points: readonly { x: number; z: number }[]): void {
    const cx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
    const cz = points.reduce((sum, p) => sum + p.z, 0) / points.length;
    const text = points.map((p) => `${(p.x - cx).toFixed(2)},${(p.z - cz).toFixed(2)}`).join(' ');
    const id = newId();
    this.act('Draw shape', (project) => {
      const op: Operation = { type: 'ADD', entity: { id, type: 'profile', params: { points: text }, position: [cx, 0, cz] } };
      const next = reduce(project, op);
      return [{ ...op, entity: { ...op.entity, position: [cx, restingHeight(findEntity(next, id)!, next), cz] } }];
    }, [id]);
  }

  /** Adds prepared parts, such as an approved proposal, as one step. */
  insert(label: string, builder: Builder): boolean {
    const ids = builder.ops.flatMap((op) => (op.type === 'ADD' && op.entity.id ? [op.entity.id] : []));
    const ok = this.act(label, () => builder.ops, ids);
    if (ok) this.viewport.focus(boundsOfMany(ids, this.project));
    return ok;
  }

  /** Copies saved parts into this project with new ids. */
  insertSaved(name: string, entities: readonly Entity[]): void {
    const ids = new Map(entities.map((entity) => [entity.id, newId()]));
    const groups = new Map<string, string>();
    this.act(`Add ${name}`, () => entities.map((entity): Operation => {
      if (entity.group && !groups.has(entity.group)) groups.set(entity.group, newId('g'));
      return { type: 'ADD', entity: { ...entity, id: ids.get(entity.id), parent: ids.get(entity.parent ?? '') ?? null, host: ids.get(entity.host ?? '') ?? null, group: entity.group ? groups.get(entity.group) : null, locked: false } };
    }), [...ids.values()]);
    this.bringIntoView([...ids.values()]);
  }

  // Changing ----------------------------------------------------------------

  /** Deletes after asking. Returns true once the parts are really gone. */
  async remove(ids = this.chosen()): Promise<boolean> {
    if (!ids.length) {
      const wire = this.project.wires.find((item) => item.id === this.wires.selected);
      return !!wire && this.act('Delete wire', () => [{ type: 'DISCONNECT', wires: [wire.id] }]);
    }
    const name = this.nameOf(ids);
    if (!(await this.confirm(`Delete ${name}? You can undo this.`, 'Delete'))) return false;
    const done = this.act(`Delete ${name}`, (project) => {
      const alive = ids.filter((id) => findEntity(project, id));
      return alive.length ? [{ type: 'REMOVE', ids: alive }] : [];
    });
    if (done) this.say(`Deleted ${name}.`);
    return done;
  }

  private copy(label: string, make: (project: Project, ids: string[]) => { ops: Operation[]; ids: string[] }, ids?: readonly string[]): boolean {
    const from = this.chosen(ids);
    if (!from.length) return false;
    let made: string[] = [];
    const ok = this.act(`${label} ${this.nameOf(from)}`, (project) => {
      const result = make(project, from);
      made = result.ids;
      return result.ops;
    });
    if (ok) this.store.select(made);
    return ok;
  }

  duplicate = (ids?: readonly string[]): boolean => this.copy('Duplicate', (project, from) => duplicateOps(project, from), ids);
  mirror = (axis: AxisName, ids?: readonly string[]): boolean => this.copy('Mirror', (project, from) => mirrorOps(project, from, axis), ids);

  pattern(shape: 'line' | 'circle', count: number, spacing: number | null = null, ids?: readonly string[]): boolean {
    return this.copy('Pattern', (project, from) => {
      const size = boundsOfMany(from, project).getSize(new THREE.Vector3());
      if (shape === 'line') return linearArrayOps(project, from, count, [spacing ?? Math.ceil(size.x * 1.25), 0, 0]);
      const center = boundsOfMany(from, project).getCenter(new THREE.Vector3());
      const radius = spacing ?? Math.max(size.x, size.z) * Math.max(1.2, count / 5);
      return circularArrayOps(project, from, count, 'y', [center.x - radius, center.y, center.z]);
    }, ids);
  }

  move(by: Vec3, ids?: readonly string[], label = 'Move'): boolean {
    const from = this.chosen(ids);
    return this.act(`${label} ${this.nameOf(from)}`, (project) => moveOps(project, from, by));
  }

  rotate(axis: AxisName, degrees: number, ids?: readonly string[]): boolean {
    const from = this.chosen(ids);
    return this.act(`Rotate ${this.nameOf(from)}`, (project) => rotateOps(project, from, turn(axis, degrees), this.pivot(project, from)));
  }

  resize(factor: number, ids?: readonly string[]): boolean {
    const from = this.chosen(ids);
    const ok = this.act(`Resize ${this.nameOf(from)}`, (project) => scaleOps(project, from, factor, this.pivot(project, from)));
    if (!ok && from.length) this.say('Real components keep their real size.', 'warn');
    return ok;
  }

  private pivot(project: Project, ids: readonly string[]): Vec3 {
    const items = movable(project, ids);
    return items.length === 1 ? placementOf(items[0], project).position : fromVector(boundsOfMany(ids, project).getCenter(new THREE.Vector3()));
  }

  /** Changes settings and keeps the part standing on what it stood on. */
  setParams(id: string, params: Params): boolean {
    const entity = findEntity(this.project, id);
    if (!entity) return false;
    return this.act(`Change ${entity.name}`, (project) => {
      const op: Operation = { type: 'SET_PARAMS', id, params };
      const next = reduce(project, op);
      const lift = worldBounds(entity, project).min.y - worldBounds(findEntity(next, id)!, next).min.y;
      return entity.host || Math.abs(lift) < 1e-6 ? [op] : [op, { type: 'UPDATE', id, patch: { position: add(entity.position, [0, lift, 0]) } }];
    });
  }

  update(ids: readonly string[], patch: EntityPatch, label: string): boolean {
    return this.act(`${label} ${this.nameOf(ids)}`, () => ids.map((id) => ({ type: 'UPDATE', id, patch })));
  }

  setMaterial(material: string, ids?: readonly string[]): boolean {
    const from = this.chosen(ids);
    return from.length > 0 && this.update(from, { material }, 'Change material of');
  }

  setLocked(locked: boolean, ids?: readonly string[]): boolean {
    const from = this.chosen(ids);
    return from.length > 0 && this.update(from, { locked }, locked ? 'Lock' : 'Unlock');
  }

  hide(ids?: readonly string[]): boolean {
    const from = this.chosen(ids);
    const ok = from.length > 0 && this.update(from, { hidden: true }, 'Hide');
    if (ok) this.store.select([]);
    return ok;
  }

  isolate(ids?: readonly string[]): boolean {
    const keep = new Set(this.chosen(ids));
    return keep.size > 0 && this.act('Isolate', (project) => project.entities.filter((e) => e.hidden === keep.has(e.id)).map((e) => ({ type: 'UPDATE', id: e.id, patch: { hidden: !keep.has(e.id) } })));
  }

  showAll(): boolean {
    this.setFloorFilter(null);
    return this.act('Show all', (project) => project.entities.filter((e) => e.hidden).map((e) => ({ type: 'UPDATE', id: e.id, patch: { hidden: false } })));
  }

  group(ids?: readonly string[]): boolean {
    const from = this.chosen(ids);
    if (from.length < 2) {
      this.say('Select two or more parts to group.', 'warn');
      return false;
    }
    return this.update(from, { group: newId('g') }, 'Group');
  }

  ungroup(ids?: readonly string[]): boolean {
    const from = this.chosen(ids).filter((id) => findEntity(this.project, id)?.group);
    return from.length > 0 && this.update(from, { group: null }, 'Ungroup');
  }

  align(axis: AxisName, edge: AlignEdge, ids?: readonly string[]): boolean {
    const from = this.chosen(ids);
    if (from.length < 2) {
      this.say('Select two or more parts to align. Hold Shift to select several.', 'warn');
      return false;
    }
    return this.act('Align', (project) => alignOps(project, from, axis, edge));
  }

  /** Joins a pipe end, or any matching port, to another part. */
  attach(id: string, to: string): boolean {
    return this.act('Join parts', (project) => attachOps(project, id, to));
  }

  /** Keeps a part moving together with another one. */
  setParent(id: string, parent: string | null): boolean {
    return this.update([id], { parent }, parent ? 'Attach' : 'Detach');
  }

  async combine(kind: BooleanKind, ids?: readonly string[]): Promise<boolean> {
    const from = this.chosen(ids);
    if (from.length < 2) {
      this.say(kind === 'difference' ? 'Select the part to keep, then hold Shift and select the parts to cut away.' : 'Select two or more parts.', 'warn');
      return false;
    }
    const entities = from.map((id) => findEntity(this.project, id)!);
    return this.solidify(kind, entities, { union: 'Combine', difference: 'Cut', intersection: 'Intersect' }[kind]);
  }

  private async solidify(kind: BooleanKind, entities: readonly Entity[], label: string, extra: readonly Entity[] = []): Promise<boolean> {
    if (entities.some((entity) => partDef(entity.type)?.pins)) {
      this.say('Electronic components cannot be cut or combined. Use plain shapes.', 'warn');
      return false;
    }
    if (entities.some((entity) => entity.host || entity.type === 'wall')) {
      this.say('Walls stay editable, so they cannot be cut here. Add a door or window instead.', 'warn');
      return false;
    }
    const before = this.project;
    try {
      const result = await combine(kind, [...entities, ...extra], before);
      if (before !== this.project) throw new OperationError('The project changed while this was being worked out. Try again.');
      const id = newId();
      const [first] = entities;
      return this.act(`${label} ${first.name}`, () => [
        { type: 'REMOVE', ids: entities.map((entity) => entity.id) },
        { type: 'ADD', entity: { id, type: 'solid', name: first.name, solid: result.solid, position: result.center, material: first.material, group: entities.length === 1 ? first.group : null, notes: first.notes } },
      ], [id]);
    } catch (error) {
      this.say(error instanceof Error ? error.message : String(error), 'warn');
      return false;
    }
  }

  /** Plates change their hole settings; other shapes really get cut. */
  async addHoles(id: string, count: number, diameter: number | null): Promise<boolean> {
    const entity = findEntity(this.project, id);
    if (!entity) return false;
    const def = partDef(entity.type)!;
    if (def.params.some((param) => param.key === 'holes')) return this.setParams(id, { holes: count, ...(diameter ? { holeDiameter: diameter } : {}) });
    const box = worldBounds(entity, this.project);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const d = diameter ?? Math.max(1, Math.round(Math.min(size.x, size.z) * 0.12));
    if (d >= Math.min(size.x, size.z)) {
      this.say(`A ${d} mm hole does not fit in ${entity.name}.`, 'warn');
      return false;
    }
    const drills = holeLayout(count, size.x, size.z, Math.max(d, Math.min(size.x, size.z) * 0.2)).map(([x, z], i) =>
      makeEntity(this.project, { id: `drill${i}`, type: 'cylinder', params: { diameter: d, height: size.y * 1.5 + 2 }, position: [center.x + x, center.y, center.z + z] }));
    return this.solidify('difference', [entity], 'Drill', drills);
  }

  connect(from: PinRef, to: PinRef, color?: string): boolean {
    const kinds = [from, to].map((ref) => partDef(findEntity(this.project, ref.entity)?.type ?? '')?.pins?.(findEntity(this.project, ref.entity)!.params).find((pin) => pin.name === ref.pin)?.kind);
    const pick = color ?? (kinds.includes('ground') ? '#8fa9b3' : kinds.some((kind) => kind?.startsWith('power')) ? '#e2574c' : WIRE_COLORS[this.project.wires.length % WIRE_COLORS.length]);
    const name = (ref: PinRef): string => `${findEntity(this.project, ref.entity)?.name} ${ref.pin}`;
    const label = `Connect ${name(from)} to ${name(to)}`;
    const ok = this.act(label, () => [{ type: 'CONNECT', from, to, color: pick }]);
    if (ok) this.say(`Connected ${name(from)} to ${name(to)}.`);
    return ok;
  }

  setProject(patch: { name?: string; units?: UnitId; workspace?: WorkspaceId; notes?: string }, label = 'Project settings'): boolean {
    const changed = Object.entries(patch).some(([key, value]) => this.project[key as keyof typeof patch] !== value);
    return changed && this.act(label, () => [{ type: 'SET_PROJECT', patch }]);
  }

  addFloor(): void {
    const { floors } = this.project;
    const last = floors[floors.length - 1];
    this.act('Add floor', () => [{ type: 'SET_PROJECT', patch: { floors: [...floors, { name: `Floor ${floors.length}`, elevation: last.elevation + 2900 }] } }]);
    this.floor = this.project.floors.length - 1;
    this.onView?.();
  }

  setFloorFilter(floor: number | null): void {
    this.layer.floorFilter = floor;
    this.onView?.();
  }

  undo = (): boolean => {
    const label = this.store.undo();
    this.say(label ? `Undid: ${label}` : 'There is nothing to undo.');
    return label !== null;
  };

  redo = (): boolean => {
    const label = this.store.redo();
    this.say(label ? `Redid: ${label}` : 'There is nothing to redo.');
    return label !== null;
  };

  // Looking -----------------------------------------------------------------

  setMode(mode: VisualMode): void {
    this.view.mode = mode;
    this.layer.setMode(mode);
    (this.viewport.scene.background as THREE.Color).setHex(mode === 'blueprint' ? VISUAL.blueprintBackground : VISUAL.background);
    this.onView?.();
    this.viewport.invalidate();
  }

  setExplode(amount: number): void {
    this.view.explode = Math.min(1, Math.max(0, amount));
    this.layer.exploded = this.view.explode;
    // Wires hide while parts are apart, because their ends are no longer in place.
    this.wires.refresh();
    this.onView?.();
  }

  setSection(change: Partial<StudioView['section']>): void {
    Object.assign(this.view.section, change);
    this.placeSection();
    this.onView?.();
  }

  private placeSection(): void {
    const { on, axis, at } = this.view.section;
    const { clipping } = this.layer.materials;
    const box = boundsOfMany(this.project.entities.map((entity) => entity.id), this.project);
    const active = on && !box.isEmpty();
    const was = clipping.length;
    clipping.length = active ? 1 : 0;
    if (active) {
      const cut = THREE.MathUtils.lerp(box.min[axis], box.max[axis], at);
      const normal = new THREE.Vector3(axis === 'x' ? -1 : 0, axis === 'y' ? -1 : 0, axis === 'z' ? -1 : 0);
      clipping[0] ??= new THREE.Plane();
      clipping[0].set(normal, cut);
    }
    if (was !== clipping.length) this.layer.materials.refresh();
    this.viewport.invalidate();
  }

  look(view: ViewName): void {
    this.viewport.look(view);
  }

  focus(ids: readonly string[] = [...this.store.selection]): void {
    const all = ids.length ? ids : this.project.entities.map((entity) => entity.id);
    if (all.length) this.viewport.focus(boundsOfMany(all, this.project));
    else this.viewport.home(this.project.workspace);
  }

  setWorkspace(workspace: WorkspaceId): void {
    this.setProject({ workspace }, 'Switch workspace');
  }

  /** Tries operations without keeping them, to learn whether they would be allowed. */
  allowed(ops: readonly Operation[]): string | null {
    try {
      reduceAll(this.project, ops);
      return null;
    } catch (error) {
      if (error instanceof OperationError) return error.message;
      throw error;
    }
  }
}
