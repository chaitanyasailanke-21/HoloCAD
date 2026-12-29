import { canPower, checkSummary, compatible, countParts, describePins, explain, sizeOf, type Answer } from '../assistant/answers';
import { findEntity, type Entity } from '../core/model';
import { formatLength } from '../core/units';
import { materialOf } from '../parts/materials';
import { partDef } from '../parts/registry';
import type { ToolId } from '../tools/pointerTool';
import { parseCommand, type Intent } from '../voice/intents';
import { MODE_NAMES } from '../visual';
import { proposeBracket, proposeBuilding, proposeEnclosure, type Proposal } from './proposals';
import type { Studio } from './studio';

/** Things a command may ask the interface to do. */
export interface CommandHost {
  propose(proposal: Proposal): void;
  /** Accepts or drops the open proposal or question. Returns null when nothing was waiting. */
  answerPending(yes: boolean): string | null;
  openPanel(id: string): void;
  openTemplate(id: string): Promise<string | null>;
  exportAs(format: string): Promise<string | null>;
  save(): Promise<string | null>;
  newProject(): Promise<string | null>;
  setTool(tool: ToolId): void;
}

export interface Reply extends Answer { readonly ok: boolean; readonly action: string }

const done = (action: string, text: string): Reply => ({ ok: true, action, text });
const failed = (action: string, text: string): Reply => ({ ok: false, action, text });

/**
 * Runs spoken or typed commands. A reply claims success only after the project itself
 * shows the change, and one sentence is always one undo step.
 */
export class CommandRunner {
  /** The last part a command touched, so "it" keeps its meaning. */
  private recent: string | null = null;
  private refusal = '';

  constructor(private readonly studio: Studio, private readonly host: CommandHost) {}

  /** Refusals shown on screen are also given as the answer. */
  noteRefusal(message: string): void {
    this.refusal = message;
  }

  async run(text: string): Promise<Reply> {
    const { studio } = this;
    const parsed = parseCommand(text, { project: studio.project, selection: studio.store.selection, recent: this.recent });
    if (parsed.kind === 'clarify') return failed('Question', parsed.question);
    if (parsed.kind === 'unknown') return failed('Not understood', 'I did not understand that. Try "add an ESP32", "make it 50 mm tall" or "help".');
    const replies: Reply[] = [];
    await studio.store.group(text.trim().slice(0, 60), async () => {
      for (const intent of parsed.intents) {
        this.refusal = '';
        const reply = await this.perform(intent);
        replies.push(reply);
        if (!reply.ok) break;
      }
    });
    if (replies.length === 1) return replies[0];
    return { ok: replies.every((reply) => reply.ok), action: replies.map((reply) => reply.action).join(', '), text: replies.map((reply) => reply.text).join(' ') };
  }

  private names(ids: readonly string[]): string {
    const names = ids.map((id) => findEntity(this.studio.project, id)?.name ?? 'a part');
    return names.length > 3 ? `${names.length} parts` : names.join(', ');
  }

  /** Success is judged by the project having changed, not by the request having been made. */
  private changed(action: string, work: () => boolean, text: () => string): Reply {
    const before = this.studio.project;
    const ok = work() && this.studio.project !== before;
    return ok ? done(action, text()) : failed(action, this.refusal || 'Nothing changed.');
  }

  private async perform(intent: Intent): Promise<Reply> {
    const { studio, host } = this;
    const { project } = studio;
    const size = (mm: number): string => formatLength(mm, studio.project.units);
    switch (intent.type) {
      case 'ADD_COMPONENT': {
        const ids = studio.addPart(intent.part, intent.params, { count: intent.count, material: intent.material });
        const made = ids.map((id) => findEntity(studio.project, id)).filter((entity): entity is Entity => !!entity);
        if (made.length !== intent.count) return failed('Add part', this.refusal || 'The part could not be added.');
        this.recent = made[made.length - 1].id;
        return done('Add part', made.length > 1 ? `Added ${made.length} x ${partDef(intent.part)?.name}.` : `Added ${made[0].name}.`);
      }
      case 'ADD_WALL': {
        const { target } = studio.viewport.controls;
        const y = Math.round(target.z / 100) * 100;
        const x = Math.round(target.x / 100) * 100;
        const id = studio.addWall({ x: x - intent.length / 2, z: y }, { x: x + intent.length / 2, z: y }, intent.height ?? 2700);
        if (!findEntity(studio.project, id)) return failed('Add wall', this.refusal);
        this.recent = id;
        const extras: string[] = [];
        for (const type of ['door', 'window'] as const) {
          if (!intent[type]) continue;
          studio.store.select([id]);
          if (studio.addPart(type).length) extras.push(`a ${type}`);
        }
        studio.store.select([id]);
        studio.focus([id]);
        return done('Add wall', `Added a wall ${size(intent.length)} long${extras.length ? ` with ${extras.join(' and ')}` : ''}.`);
      }
      case 'CREATE_BUILDING': {
        host.propose(proposeBuilding(intent, studio.viewport.controls.target.clone().setY(0)));
        return done('Propose building', 'Here is a proposal. Change the numbers if you like, then say "create it" or press Create.');
      }
      case 'CREATE_BRACKET_FOR':
        host.propose(proposeBracket(project, intent.target));
        return done('Propose bracket', `Here is a bracket sized for ${this.names([intent.target])}. Say "create it" to add it.`);
      case 'CREATE_ENCLOSURE_FOR':
        host.propose(proposeEnclosure(project, intent.targets));
        return done('Propose enclosure', 'Here is an enclosure sized for those parts. Say "create it" to add it.');
      case 'OPEN_TEMPLATE': return this.outcome('Open template', await host.openTemplate(intent.template));
      case 'CONNECT_COMPONENT_PINS': {
        const ok = studio.connect(intent.from, intent.to);
        const name = (ref: typeof intent.from): string => `${this.names([ref.entity])} ${ref.pin}`;
        return ok ? done('Connect pins', `Connected ${name(intent.from)} to ${name(intent.to)}.`) : failed('Connect pins', this.refusal);
      }
      case 'ATTACH_PORTS':
        return this.changed('Join parts', () => studio.attach(intent.part, intent.to), () => `Joined ${this.names([intent.part])} to ${this.names([intent.to])}.`);
      case 'MODIFY_DIMENSIONS':
        this.recent = intent.targets[0];
        return this.changed('Change size', () => intent.targets.map((id) => studio.setParams(id, intent.params)).every(Boolean), () => {
          const entity = findEntity(studio.project, intent.targets[0])!;
          const values = Object.keys(intent.params).map((key) => {
            const def = partDef(entity.type)?.params.find((param) => param.key === key);
            const value = entity.params[key];
            return `${def?.label.toLowerCase() ?? key} ${def?.kind === 'length' ? size(Number(value)) : value}`;
          });
          return `${this.names(intent.targets)}: ${values.join(', ')}.`;
        });
      case 'ADD_HOLES': {
        const before = studio.project;
        const ok = await studio.addHoles(intent.target, intent.count, intent.diameter);
        return ok && before !== studio.project ? done('Add holes', `Added ${intent.count} ${intent.count === 1 ? 'hole' : 'holes'}.`) : failed('Add holes', this.refusal || 'Nothing changed.');
      }
      case 'ROTATE': return this.changed('Rotate', () => studio.rotate(intent.axis, intent.degrees, intent.targets), () => `Rotated ${this.names(intent.targets)} by ${intent.degrees} degrees around ${intent.axis.toUpperCase()}.`);
      case 'MOVE': return this.changed('Move', () => studio.move(intent.by, intent.targets), () => `Moved ${this.names(intent.targets)} by ${size(Math.hypot(...intent.by))}.`);
      case 'SCALE': return this.changed('Resize', () => studio.resize(intent.factor, intent.targets), () => `Resized ${this.names(intent.targets)} to ${Math.round(intent.factor * 100)}%.`);
      case 'SET_MATERIAL': return this.changed('Set material', () => studio.setMaterial(intent.material, intent.targets), () => `${this.names(intent.targets)} is now ${materialOf(intent.material).name}.`);
      case 'RENAME': return this.changed('Rename', () => studio.update([intent.target], { name: intent.name }, 'Rename'), () => `Renamed to ${intent.name}.`);
      case 'DELETE': {
        const name = this.names(intent.targets);
        return (await studio.remove([...intent.targets])) ? done('Delete', `Deleted ${name}.`) : failed('Delete', this.refusal || 'Nothing was deleted.');
      }
      case 'DUPLICATE': return this.changed('Duplicate', () => studio.duplicate(intent.targets), () => 'Duplicated. The copy is selected.');
      case 'MIRROR': return this.changed('Mirror', () => studio.mirror(intent.axis, intent.targets), () => 'Added a mirrored copy.');
      case 'PATTERN': return this.changed('Pattern', () => studio.pattern(intent.shape, intent.count, intent.spacing, intent.targets), () => `Made a pattern of ${intent.count}.`);
      case 'ALIGN': return this.changed('Align', () => studio.align(intent.axis, intent.edge), () => 'Aligned.');
      case 'BOOLEAN': return (await studio.combine(intent.kind)) ? done('Combine shapes', 'Done. The result is one solid part.') : failed('Combine shapes', this.refusal);
      case 'GROUP': return this.changed('Group', () => studio.group(intent.targets), () => 'Grouped. They now move together.');
      case 'UNGROUP': return this.changed('Ungroup', () => studio.ungroup(intent.targets), () => 'Ungrouped.');
      case 'HIDE': return this.changed('Hide', () => studio.hide(intent.targets), () => 'Hidden. Say "show all" to bring it back.');
      case 'ISOLATE': return this.changed('Isolate', () => studio.isolate(intent.targets), () => 'Showing only that. Say "show all" to see the rest.');
      case 'LOCK': return this.changed('Lock', () => studio.setLocked(true, intent.targets), () => `Locked ${this.names(intent.targets)}.`);
      case 'UNLOCK': return this.changed('Unlock', () => studio.setLocked(false, intent.targets), () => `Unlocked ${this.names(intent.targets)}.`);
      case 'SHOW_ALL': studio.showAll(); return done('Show all', 'Everything is visible.');
      case 'SELECT':
        studio.store.select(intent.targets);
        [this.recent] = intent.targets;
        return done('Select', `Selected ${this.names(intent.targets)}.`);
      case 'SELECT_ALL': studio.store.select(project.entities.map((entity) => entity.id)); return done('Select all', `Selected ${project.entities.length} parts.`);
      case 'DESELECT': studio.store.select([]); return done('Deselect', 'Nothing is selected.');
      case 'FOCUS': studio.focus(intent.targets); return done('Focus', `Looking at ${this.names(intent.targets)}.`);
      case 'SET_VIEW': studio.look(intent.view); return done('Change view', `${intent.view[0].toUpperCase()}${intent.view.slice(1)} view.`);
      case 'SET_PROJECTION': studio.viewport.setOrthographic(intent.orthographic); studio.onView?.(); return done('Change camera', intent.orthographic ? 'Orthographic view.' : 'Perspective view.');
      case 'SET_MODE': studio.setMode(intent.mode); return done('Change look', `${MODE_NAMES[intent.mode]} look.`);
      case 'EXPLODE': studio.setExplode(intent.amount); return done('Explode', intent.amount ? 'Parts are spread out for viewing. Their real positions are unchanged.' : 'Parts are back together.');
      case 'SECTION': studio.setSection({ on: intent.on }); if (intent.on) host.openPanel('view'); return done('Section view', intent.on ? 'Section view on. Move the slider to cut elsewhere.' : 'Section view off.');
      case 'SET_WORKSPACE': studio.setWorkspace(intent.workspace); return done('Switch workspace', `${intent.workspace[0].toUpperCase()}${intent.workspace.slice(1)} workspace.`);
      case 'SET_TOOL': host.setTool(intent.tool); return done('Change tool', `The ${intent.tool} tool is ready.`);
      case 'EXPORT':
        if (!intent.format) { host.openPanel('export'); return done('Export', 'Choose a file type in the Export panel.'); }
        return this.outcome('Export', await host.exportAs(intent.format), 'The file went to your Downloads folder.');
      case 'SHOW_PANEL': host.openPanel(intent.panel); return done('Open panel', 'Opened.');
      case 'ASK': return { ok: true, action: 'Question', ...this.answer(intent) };
      case 'SIMULATE': return this.simulate();
      case 'SAVE': return this.outcome('Save', await host.save());
      case 'NEW_PROJECT': return this.outcome('New project', await host.newProject());
      case 'UNDO': return studio.undo() ? done('Undo', 'Undone.') : failed('Undo', 'There is nothing to undo.');
      case 'REDO': return studio.redo() ? done('Redo', 'Redone.') : failed('Redo', 'There is nothing to redo.');
      case 'ZOOM_IN': studio.viewport.zoom(1.5); return done('Zoom', 'Closer.');
      case 'ZOOM_OUT': studio.viewport.zoom(1 / 1.5); return done('Zoom', 'Farther.');
      case 'CONFIRM': { const text = host.answerPending(true); return text === null ? failed('Confirm', 'There is nothing waiting for a yes.') : done('Confirm', text); }
      case 'CANCEL': { const text = host.answerPending(false); return done('Cancel', text ?? 'Nothing was waiting.'); }
      case 'HELP': host.openPanel('help'); return done('Help', 'The help panel lists what you can say, press and do with your hands.');
    }
  }

  private outcome(action: string, problem: string | null, text = `${action}: done.`): Reply {
    return problem === null ? done(action, text) : failed(action, problem);
  }

  private answer(intent: Extract<Intent, { type: 'ASK' }>): Answer {
    const { project } = this.studio;
    const target = intent.target ?? this.recent;
    switch (intent.question) {
      case 'compatible': return compatible(project, target);
      case 'can-power': return canPower(project, target, intent.other);
      case 'pins': return describePins(project, target);
      case 'explain': return explain(project, target);
      case 'size': return sizeOf(project, target);
      case 'count': return countParts(project);
      case 'check': return checkSummary(project);
    }
  }

  private async simulate(): Promise<Reply> {
    this.host.openPanel('checks');
    try {
      const result = await this.studio.simulate();
      const lit = [...result.milliamps].map(([id, value]) => `${this.names([id])} ${Math.abs(value).toFixed(2)} mA`).slice(0, 4);
      return done('Simulate', `ngspice solved the circuit.${lit.length ? ` ${lit.join(', ')}.` : ''} Checks lists every value and assumption.`);
    } catch (error) {
      return failed('Simulate', error instanceof Error ? error.message : String(error));
    }
  }
}

