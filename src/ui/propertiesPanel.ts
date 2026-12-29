import { analyse, describePin } from '../circuits/nets';
import { findEntity, type Entity, type Vec3 } from '../core/model';
import { pinsOf, portsOf } from '../geometry/entityGeometry';
import { knowledgeFor } from '../knowledge/records';
import { MATERIALS, isMaterial, materialOf } from '../parts/materials';
import { angle, choice, len } from '../parts/params';
import { partDef } from '../parts/registry';
import type { Files } from '../studio/files';
import type { Studio } from '../studio/studio';
import { button, el } from './dom';
import { field, row, section, segments, type Field } from './fields';

const AXES = ['X', 'Y', 'Z'] as const;
const WIRE_COLORS = ['#e2574c', '#8fa9b3', '#e3bf2f', '#5ec27a', '#5aa2ff', '#3fd8ff', '#d98cff', '#ff9a5c'];

/** Everything about the selected part, wire or group. */
export class PropertiesPanel {
  readonly root = el('div', 'properties');
  private key = '';
  private updates: ((entity: Entity) => void)[] = [];

  constructor(private readonly studio: Studio, private readonly files: Files, private readonly savedPart: () => void) {
    studio.store.onProject(() => this.sync());
    studio.store.onSelection(() => this.sync());
    studio.wires.onSelect = () => this.sync();
    this.sync();
  }

  private sync(): void {
    const { studio } = this;
    const { store, project, wires } = studio;
    const single = store.single;
    const wire = !store.selection.size && wires.selected ? project.wires.find((item) => item.id === wires.selected) : undefined;
    const key = wire ? `wire|${wire.id}|${wire.color}` : single
      ? [single.id, single.type, single.name, single.locked, single.hidden, single.mirrored, single.group, single.parent, single.material, single.axis, project.units, project.floors.length, single.floor, pinsOf(single).length, Object.keys(single.params).length, project.wires.filter((w) => w.from.entity === single.id || w.to.entity === single.id).map((w) => w.id).join()].join('|')
      : `${[...store.selection].join()}|${project.units}|${store.selection.size ? 0 : project.entities.length}`;
    if (key === this.key) {
      if (single) for (const update of this.updates) update(single);
      return;
    }
    this.key = key;
    this.updates = [];
    if (wire) this.root.replaceChildren(...this.wire(wire.id));
    else if (single) this.root.replaceChildren(...this.part(single));
    else if (store.selection.size) this.root.replaceChildren(...this.several(store.selection.size));
    else this.root.replaceChildren(el('p', 'empty', project.entities.length ? 'Select a part to see and change its details. Shift-click selects several.' : 'The project is empty. Add a part from the library, or open a template under Projects.'));
  }

  private live(made: Field, read: (entity: Entity) => string | number | boolean): HTMLElement {
    this.updates.push((entity) => made.set(read(entity)));
    return made.root;
  }

  private actions(...items: [string, string, () => unknown][]): HTMLElement {
    return el('div', 'actions', '', ...items.map(([label, hint, run]) => button(label, hint, () => void run())));
  }

  private part(entity: Entity): HTMLElement[] {
    const { studio } = this;
    const { id } = entity;
    const { units } = studio.project;
    const def = partDef(entity.type)!;
    const out: HTMLElement[] = [];
    const name = field({ key: 'name', label: 'Name', kind: 'text', default: '' }, entity.name, units, (value) => studio.update([id], { name: String(value) }, 'Rename'));
    out.push(section(def.name, this.live(name, (e) => e.name)));

    if (def.params.length) {
      out.push(section(def.fixedSize ? 'Settings' : 'Dimensions', ...def.params.filter((param) => !(entity.type === 'profile' && param.key === 'points')).map((param) =>
        this.live(field(param, entity.params[param.key], units, (value) => studio.setParams(id, { [param.key]: value })), (e) => e.params[param.key]))));
    }
    if (!entity.host) {
      const shift = (kind: 'position' | 'rotation', i: number) => (value: string | number | boolean): boolean => {
        const next = [...entityNow()[kind]] as [number, number, number];
        next[i] = Number(value);
        if (kind === 'position') return studio.move(next.map((v, k) => v - entityNow().position[k]) as unknown as Vec3, [id]);
        return studio.update([id], { rotation: next }, 'Rotate');
      };
      const entityNow = (): Entity => findEntity(studio.project, id)!;
      out.push(section('Position', ...AXES.map((axis, i) => this.live(field(len(axis, axis, 0, -1e7, 1e7), entity.position[i], units, shift('position', i)), (e) => e.position[i]))));
      out.push(section('Rotation', ...AXES.map((axis, i) => this.live(field(angle(axis, axis, 0, -360, 360), entity.rotation[i], units, shift('rotation', i)), (e) => e.rotation[i]))));
    }
    if (entity.material && isMaterial(entity.material)) {
      const names = MATERIALS.map((material) => material.name);
      const pick = field(choice('material', 'Material', names, materialOf(entity.material).name), materialOf(entity.material).name, units, (value) => studio.setMaterial(MATERIALS.find((m) => m.name === value)!.id, [id]));
      out.push(section('Material', pick.root));
    }
    const axis = segments('May turn around', [['free', 'Any'], ['x', 'X'], ['y', 'Y'], ['z', 'Z']] as const, (value) => studio.update([id], { axis: value }, 'Limit turning of'));
    axis.set(entity.axis);
    const others = studio.project.entities.filter((other) => other.id !== id && !other.host);
    const parent = el('select');
    parent.setAttribute('aria-label', 'Moves with');
    parent.append(new Option('Nothing', ''), ...others.slice(0, 300).map((other) => new Option(other.name, other.id)));
    parent.value = entity.parent ?? '';
    parent.addEventListener('change', () => { if (!studio.setParent(id, parent.value || null)) parent.value = findEntity(studio.project, id)?.parent ?? ''; });
    const limits = [row('May turn around', axis.root), ...(entity.host ? [] : [row('Moves with', parent)])];
    if (studio.project.floors.length > 1 && !entity.host) {
      const names = studio.project.floors.map((floor) => floor.name);
      limits.push(field(choice('floor', 'Floor', names, names[entity.floor]), names[entity.floor], units, (value) => studio.update([id], { floor: names.indexOf(String(value)) }, 'Change floor of')).root);
    }
    out.push(section('Constraints', ...limits));
    out.push(section('Actions', this.actions(
      ['Duplicate', 'Duplicate (Ctrl+D)', () => studio.duplicate()], ['Mirror', 'Add a mirrored copy', () => studio.mirror('x')],
      [entity.locked ? 'Unlock' : 'Lock', 'Protect from changes (L)', () => studio.setLocked(!entity.locked)], [entity.hidden ? 'Show' : 'Hide', 'Hide or show', () => (entity.hidden ? studio.update([id], { hidden: false }, 'Show') : studio.hide())],
      ['Row of 4', 'Repeat in a line', () => studio.pattern('line', 4)], ['Ring of 6', 'Repeat in a circle', () => studio.pattern('circle', 6)],
      ['Drill 4 holes', 'Cut four holes downward through this part', () => studio.addHoles(id, 4, null)], ['Turn 90°', 'Turn upright axis by 90 degrees', () => studio.rotate('y', 90)],
      ['Save part', 'Keep this part in your library', () => this.savePart()], ['Delete', 'Delete (Del)', () => studio.remove()],
    )));
    out.push(...this.connections(entity));
    out.push(...this.facts(entity));
    return out;
  }

  private async savePart(): Promise<void> {
    const parts = this.studio.store.selectedEntities;
    const { name } = parts[0];
    try {
      await this.files.library.savePart(parts.length > 1 ? `${name} and ${parts.length - 1} more` : name, parts);
      this.studio.say('Saved to your library under "Saved".');
      this.savedPart();
    } catch (error) {
      this.studio.say(error instanceof Error ? error.message : String(error), 'warn');
    }
  }

  private connections(entity: Entity): HTMLElement[] {
    const { project } = this.studio;
    const ports = portsOf(entity);
    const out: HTMLElement[] = [];
    if (ports.length) out.push(section('Openings to join', el('p', 'dim', `${ports.map((port) => port.name).join(', ')}. Drag a part so its opening is near another one, and it joins when you let go.`)));
    const pins = pinsOf(entity);
    if (!pins.length) return out;
    const circuit = analyse(project);
    const wired = pins.filter((pin) => project.wires.some((wire) => [wire.from, wire.to].some((ref) => ref.entity === entity.id && ref.pin === pin.name)));
    const rows = wired.map((pin) => {
      const net = circuit.netOf(entity.id, pin.name);
      const ends = (net?.pins ?? []).filter((p) => p.entity.id !== entity.id).map((p) => describePin(project, { entity: p.entity.id, pin: p.pin.name }));
      return el('li', '', '', el('b', '', pin.name), document.createTextNode(` to ${ends.slice(0, 4).join(', ')}${ends.length > 4 ? ` and ${ends.length - 4} more` : ''}`));
    });
    out.push(section(`Connections (${wired.length} of ${pins.length} pins)`, rows.length ? el('ul', 'plain', '', ...rows) : el('p', 'dim', 'No wires yet. Press W, then drag from pin to pin.')));
    return out;
  }

  private facts(entity: Entity): HTMLElement[] {
    const record = knowledgeFor(entity);
    const note = partDef(entity.type)?.simplification;
    if (!record && !note) return [];
    const nodes: HTMLElement[] = [];
    if (record) {
      const badge = el('span', 'badge', record.status);
      badge.dataset.status = record.status;
      nodes.push(el('p', '', record.summary), badge);
      if (record.facts.length) nodes.push(el('dl', 'facts', '', ...record.facts.flatMap(([label, value, status]) => [el('dt', '', label), el('dd', '', status && status !== record.status ? `${value} (${status})` : value)])));
      if (record.notes) nodes.push(el('p', 'dim', record.notes));
      if (record.source) nodes.push(el('p', 'dim source', `Source: ${record.source}`));
    }
    if (note) nodes.push(el('p', 'dim', note));
    return [section('What is known', ...nodes)];
  }

  private several(count: number): HTMLElement[] {
    const { studio } = this;
    const line = (axis: 'x' | 'y' | 'z', names: [string, string, string]): HTMLElement => this.actions(
      [names[0], `Align ${names[0].toLowerCase()}`, () => studio.align(axis, 'min')], [names[1], 'Align centres', () => studio.align(axis, 'center')], [names[2], `Align ${names[2].toLowerCase()}`, () => studio.align(axis, 'max')]);
    const grouped = studio.store.selectedEntities.some((entity) => entity.group);
    return [
      section(`${count} parts selected`, this.actions(
        [grouped ? 'Ungroup' : 'Group', 'Move together (Ctrl+G)', () => (grouped ? studio.ungroup() : studio.group())], ['Duplicate', 'Duplicate (Ctrl+D)', () => studio.duplicate()],
        ['Mirror', 'Add a mirrored copy', () => studio.mirror('x')], ['Save part', 'Keep these in your library', () => this.savePart()],
        ['Lock', 'Protect from changes', () => studio.setLocked(true)], ['Hide', 'Hide', () => studio.hide()], ['Show only these', 'Hide everything else', () => studio.isolate()], ['Delete', 'Delete (Del)', () => studio.remove()],
      )),
      section('Align', line('x', ['Left', 'Centre', 'Right']), line('y', ['Bottom', 'Middle', 'Top']), line('z', ['Back', 'Centre', 'Front'])),
      section('Join shapes', this.actions(
        ['Combine', 'Make one solid from all', () => studio.combine('union')], ['Cut', 'Keep the first selected part and cut the others out of it', () => studio.combine('difference')], ['Overlap', 'Keep only where they overlap', () => studio.combine('intersection')],
      ), el('p', 'dim', 'Cut keeps the part you selected first.')),
    ];
  }

  private wire(id: string): HTMLElement[] {
    const { studio } = this;
    const wire = studio.project.wires.find((item) => item.id === id)!;
    const colors = WIRE_COLORS.map((color) => {
      const node = button('', `Wire colour ${color}`, () => studio.act('Colour wire', () => [{ type: 'COLOR_WIRE', id, color }]));
      node.className = 'btn swatch';
      node.style.setProperty('--swatch', color);
      node.setAttribute('aria-pressed', String(color === wire.color));
      return node;
    });
    const net = analyse(studio.project).netOf(wire.from.entity, wire.from.pin);
    return [
      section('Wire', el('p', '', `${describePin(studio.project, wire.from)} to ${describePin(studio.project, wire.to)}`), this.actions(['Delete wire', 'Delete (Del)', () => studio.remove([])])),
      section('Colour', el('div', 'swatches', '', ...colors)),
      ...(net ? [section(`Joined pins (${net.pins.length})`, el('ul', 'plain', '', ...net.pins.map((p) => el('li', '', describePin(studio.project, { entity: p.entity.id, pin: p.pin.name })))))] : []),
    ];
  }
}
