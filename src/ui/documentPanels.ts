import { analyse, describePin } from '../circuits/nets';
import { billOfMaterials } from '../circuits/reports';
import { checkCircuit } from '../circuits/rules';
import { schematicSvg } from '../circuits/schematic';
import type { Project } from '../core/model';
import { planSvg } from '../exporters/plan';
import { pinsOf } from '../geometry/entityGeometry';
import { EXPORTS, type Files } from '../studio/files';
import type { Studio } from '../studio/studio';
import { button, el } from './dom';
import { section } from './fields';

/** A panel body that redraws only while it can be seen. */
export abstract class LiveView {
  readonly root = el('div', 'live');
  visible: () => boolean = () => false;
  private stale = true;
  private queued = false;

  constructor(protected readonly studio: Studio) {
    studio.store.onProject(() => this.touch());
  }

  touch(): void {
    this.stale = true;
    if (this.queued) return;
    this.queued = true;
    // While a part is being dragged, waiting keeps the drag smooth.
    window.setTimeout(() => {
      this.queued = false;
      if (this.studio.store.previewing) this.touch();
      else this.refresh();
    }, 120);
  }

  refresh = (): void => {
    if (!this.stale || !this.visible()) return;
    this.stale = false;
    this.render(this.studio.project);
  };

  protected abstract render(project: Project): void;
}

export class SchematicView extends LiveView {
  constructor(studio: Studio) {
    super(studio);
    this.root.classList.add('drawing');
    studio.store.onSelection(() => this.touch());
    this.root.addEventListener('click', (event) => {
      const target = event.target as Element;
      const entity = target.closest('[data-entity]')?.getAttribute('data-entity');
      const wire = target.closest('[data-wire]')?.getAttribute('data-wire');
      if (entity) studio.store.select([entity], (event as MouseEvent).shiftKey ? 'toggle' : 'set');
      else if (wire) {
        studio.store.select([]);
        studio.wires.select(wire);
      }
    });
  }

  protected render(project: Project): void {
    if (!analyse(project).parts.length) this.root.replaceChildren(el('p', 'empty', 'Electronic parts appear here as a circuit drawing. Add one from the library to begin.'));
    else this.root.innerHTML = schematicSvg(project, this.studio.store.selection);
  }
}

export class PlanView extends LiveView {
  constructor(studio: Studio) {
    super(studio);
    this.root.classList.add('drawing');
  }

  protected render(project: Project): void {
    const { floor } = this.studio;
    const svg = planSvg(project, floor);
    const tabs = el('div', 'actions', '', ...project.floors.map((item, i) => {
      const tab = button(item.name, `Show ${item.name}`, () => {
        this.studio.floor = i;
        this.studio.onView?.();
        this.touch();
      });
      tab.setAttribute('aria-pressed', String(i === floor));
      return tab;
    }), button('Add floor', 'Add a floor above', () => this.studio.addFloor()));
    const sheet = el('div', 'sheet');
    if (svg) sheet.innerHTML = svg;
    else sheet.append(el('p', 'empty', 'Draw walls on this floor to see its plan.'));
    this.root.replaceChildren(tabs, sheet);
  }
}

/** Wiring checks and circuit simulation. */
export class ChecksView extends LiveView {
  private high = true;
  private running = false;

  constructor(studio: Studio) {
    super(studio);
    studio.onSimulation.add(() => this.touch());
  }

  protected render(project: Project): void {
    const issues = project.wires.length ? checkCircuit(project) : [];
    const list = issues.map((issue) => {
      const node = button('', issue.title, () => {
        this.studio.store.select(issue.entities);
        if (issue.wires.length) this.studio.wires.select(issue.wires[0]);
      });
      node.className = `issue ${issue.severity}`;
      node.append(el('b', '', `${{ error: 'Error', warning: 'Warning', info: 'Note' }[issue.severity]}: ${issue.title}`), el('span', '', issue.detail));
      return node;
    });
    const empty = project.wires.length ? 'No common wiring mistakes were found. This does not prove that the circuit is safe or complete.' : 'Connect some pins, and common wiring mistakes will show up here.';
    const level = button(this.high ? 'Output pins: on' : 'Output pins: off', 'Choose whether board output pins are on or off in the simulation', () => { this.high = !this.high; this.touch(); });
    const run = button(this.running ? 'Solving…' : 'Run simulation', 'Solve the steady state with ngspice', () => void this.simulate());
    run.classList.add('primary');
    run.disabled = this.running;
    this.root.replaceChildren(
      section('Wiring checks', ...(list.length ? list : [el('p', 'dim', empty)])),
      section('Simulation', el('p', 'dim', 'Uses the ngspice engine on this computer. It solves steady voltages and currents, not changes over time.'), el('div', 'actions', '', level, run), ...this.results(project)),
    );
  }

  private results(project: Project): HTMLElement[] {
    const run = this.studio.simulation;
    if (!run) return [];
    if (run.project !== project) return [el('p', 'warn', 'The project changed since the last run. Run it again for current values.')];
    const { result } = run;
    if (!result) return [el('p', 'warn', run.problem)];
    const name = (id: string): string => project.entities.find((entity) => entity.id === id)?.name ?? id;
    const table = (head: [string, string], rows: [string, string][]): HTMLElement => el('table', '', '', el('tr', '', '', el('th', '', head[0]), el('th', '', head[1])), ...rows.map(([a, b]) => el('tr', '', '', el('td', '', a), el('td', '', b))));
    return [
      el('p', '', 'Solved by ngspice.'),
      table(['Joined pins', 'Voltage'], [...result.volts].map(([net, value]) => [net, `${value.toFixed(3)} V`])),
      table(['Part', 'Current'], [...result.milliamps].map(([id, value]) => [name(id), `${Math.abs(value).toFixed(3)} mA`])),
      ...(result.netlist.assumptions.length ? [el('h4', '', 'Assumptions'), el('ul', 'plain', '', ...result.netlist.assumptions.map((text) => el('li', '', text)))] : []),
      ...(result.netlist.skipped.length ? [el('h4', '', 'Left out'), el('ul', 'plain', '', ...result.netlist.skipped.map((text) => el('li', '', text)))] : []),
    ];
  }

  private async simulate(): Promise<void> {
    this.running = true;
    this.touch();
    // The reason for a failure is kept with the run and shown in this panel.
    await this.studio.simulate(this.high).catch(() => null);
    this.running = false;
    this.touch();
  }
}

export class PartsListView extends LiveView {
  protected render(project: Project): void {
    const rows = billOfMaterials(project);
    if (!rows.length) return this.root.replaceChildren(el('p', 'empty', 'The parts list fills itself as you add parts.'));
    this.root.replaceChildren(el('table', '', '',
      el('tr', '', '', ...['Qty', 'Part', 'Value or size', 'Reference', 'Data'].map((text) => el('th', '', text))),
      ...rows.map((row) => el('tr', '', '', ...[String(row.quantity), row.name, row.value, row.refs.join(' '), row.status].map((text) => el('td', '', text))))));
  }
}

export class PinTableView extends LiveView {
  protected render(project: Project): void {
    const circuit = analyse(project);
    const rows = circuit.parts.flatMap((entity) => pinsOf(entity).flatMap((pin) => {
      const net = circuit.netOf(entity.id, pin.name);
      const ends = (net?.pins ?? []).filter((p) => p.entity.id !== entity.id);
      return ends.length ? [el('tr', '', '', el('td', '', entity.name), el('td', '', pin.name), el('td', '', ends.map((p) => describePin(project, { entity: p.entity.id, pin: p.pin.name })).join(', ')))] : [];
    }));
    if (!rows.length) return this.root.replaceChildren(el('p', 'empty', 'Connected pins are listed here. Press W, then drag from pin to pin.'));
    this.root.replaceChildren(el('table', '', '', el('tr', '', '', el('th', '', 'Part'), el('th', '', 'Pin'), el('th', '', 'Connects to')), ...rows));
  }
}

/** Every part in the project, with attached and grouped parts indented. */
export class OutlineView extends LiveView {
  constructor(studio: Studio) {
    super(studio);
    studio.store.onSelection(() => this.touch());
  }

  protected render(project: Project): void {
    if (!project.entities.length) return this.root.replaceChildren(el('p', 'empty', 'Parts you add are listed here.'));
    const children = new Map<string, typeof project.entities[number][]>();
    const ids = new Set(project.entities.map((entity) => entity.id));
    for (const entity of project.entities) {
      const key = entity.parent ?? entity.host ?? '';
      const home = ids.has(key) ? key : '';
      children.set(home, [...(children.get(home) ?? []), entity]);
    }
    const groups = [...new Set(project.entities.map((entity) => entity.group).filter(Boolean))];
    const rows: HTMLElement[] = [];
    const walk = (parent: string, depth: number): void => {
      for (const entity of children.get(parent) ?? []) {
        const pick = button('', `Select ${entity.name}`, () => this.studio.store.select([entity.id]));
        pick.addEventListener('click', (event) => event.shiftKey && this.studio.store.select([entity.id], 'add'));
        pick.className = 'item';
        pick.style.paddingLeft = `${14 + depth * 18}px`;
        pick.setAttribute('aria-pressed', String(this.studio.store.selection.has(entity.id)));
        const state = [entity.group ? `group ${groups.indexOf(entity.group) + 1}` : '', entity.locked ? 'locked' : '', entity.hidden ? 'hidden' : ''].filter(Boolean).join(', ');
        pick.append(el('span', '', entity.name), el('small', '', state));
        const eye = button(entity.hidden ? 'Show' : 'Hide', `${entity.hidden ? 'Show' : 'Hide'} ${entity.name}`, () => this.studio.update([entity.id], { hidden: !entity.hidden }, entity.hidden ? 'Show' : 'Hide'));
        rows.push(el('div', 'item-row', '', pick, eye));
        walk(entity.id, depth + 1);
      }
    };
    walk('', 0);
    this.root.replaceChildren(el('div', 'actions', '', button('Show all', 'Show every hidden part', () => this.studio.showAll()), button('Select all', 'Select every part (Ctrl+A)', () => this.studio.store.select(ids))), ...rows);
  }
}

export class HistoryView extends LiveView {
  constructor(studio: Studio) {
    super(studio);
    studio.store.history.onChange.add(() => this.touch());
  }

  protected render(): void {
    const { history } = this.studio.store;
    const { depth } = history;
    const { done, undone } = history.labels();
    const labels = [...done, ...undone];
    if (!labels.length) return this.root.replaceChildren(el('p', 'empty', 'Each change you make is listed here. Pick one to go back to that moment.'));
    const go = (target: number): void => {
      while (history.depth > target && this.studio.store.undo() !== null);
      while (history.depth < target && this.studio.store.redo() !== null);
    };
    this.root.replaceChildren(...['Start', ...labels].map((label, i) => {
      const step = button(label, `Go back to: ${label}`, () => go(i));
      step.className = `item${i > depth ? ' undone' : ''}`;
      step.setAttribute('aria-pressed', String(i === depth));
      return step;
    }).reverse());
  }
}

export class NotesView extends LiveView {
  private readonly text = el('textarea');

  constructor(studio: Studio) {
    super(studio);
    this.text.setAttribute('aria-label', 'Project notes');
    this.text.placeholder = 'Write anything worth remembering about this project.';
    this.text.addEventListener('keydown', (event) => event.stopPropagation());
    this.text.addEventListener('change', () => studio.setProject({ notes: this.text.value }, 'Edit notes'));
    this.root.append(this.text);
  }

  protected render(project: Project): void {
    if (document.activeElement !== this.text) this.text.value = project.notes;
  }
}

export function exportPanel(files: Files): HTMLElement {
  const groups = ['3D model', 'Electronics', 'Documents'] as const;
  return el('div', '', '', ...groups.map((group) => section(group, ...EXPORTS.filter((kind) => kind.group === group).map((kind) => {
    const node = button('', `Export ${kind.name}`, () => void files.exportAs(kind.id));
    node.className = 'item';
    node.append(el('span', '', kind.name), el('small', '', kind.detail));
    return node;
  }))));
}
