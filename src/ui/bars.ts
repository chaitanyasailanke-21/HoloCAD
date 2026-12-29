import type { UnitId, WorkspaceId } from '../core/model';
import type { CameraState } from '../gestures/handSystem';
import type { Files } from '../studio/files';
import type { Studio } from '../studio/studio';
import type { MoveMode } from '../tools/dragMath';
import type { GizmoMode } from '../tools/gizmo';
import type { ToolId } from '../tools/pointerTool';
import type { VoiceState } from '../voice/voiceInput';
import { button, el } from './dom';
import { segments } from './fields';

const WORKSPACES = [['machine', 'Machine'], ['electronics', 'Electronics'], ['architecture', 'Architecture']] as const;
const DRAGS: readonly [MoveMode, string][] = [['ground', 'Ground'], ['facing', 'Upright'], ['depth', 'Push/pull']];
const UNITS: readonly UnitId[] = ['mm', 'cm', 'm', 'in'];

/** Project, workspace and the switches that are always needed. */
export class TopBar {
  readonly root = el('header', 'topbar');
  private readonly name: HTMLButtonElement;
  private readonly save: HTMLButtonElement;
  private readonly camera: HTMLButtonElement;
  private readonly message = el('p', 'message');
  private timer = 0;

  constructor(studio: Studio, files: Files, open: { projects(): void; export(): void; panels(at: HTMLElement): void; settings(): void; camera(): void; maximise(): void }) {
    this.message.setAttribute('role', 'status');
    this.message.hidden = true;
    this.name = button('', 'Projects and templates', open.projects);
    this.name.classList.add('project-name');
    this.save = button('Save', 'Save on this computer (Ctrl+S)', () => void files.save());
    this.camera = button('Hands', 'Hand tracking: start or stop the camera (H)', open.camera);
    const workspace = segments<WorkspaceId>('Workspace', WORKSPACES, (id) => studio.setWorkspace(id));
    const panels = button('Panels', 'Open or close panels', () => open.panels(panels));
    this.root.append(
      el('div', 'bar-group', '', el('h1', '', 'HoloCAD'), this.name, this.save, button('Export', 'Export files', open.export)), workspace.root,
      el('div', 'bar-group end', '', this.camera, panels, button('Full view', 'Hide every panel (Tab)', open.maximise), button('Settings', 'Settings', open.settings)),
    );
    const refresh = (): void => {
      const { name } = studio.project;
      this.name.textContent = files.unsaved ? `${name} (not saved)` : name;
      workspace.set(studio.project.workspace);
      this.save.disabled = !files.unsaved;
    };
    files.onState = refresh;
    refresh();
  }

  get toast(): HTMLElement {
    return this.message;
  }

  setCamera(state: CameraState): void {
    this.camera.textContent = state === 'starting' ? 'Starting…' : state === 'on' ? 'Hands on' : 'Hands';
    this.camera.setAttribute('aria-pressed', String(state === 'on'));
  }

  /** Warnings stay longer than ordinary messages. */
  say(text: string, kind: 'info' | 'warn' = 'info'): void {
    window.clearTimeout(this.timer);
    this.message.textContent = text;
    this.message.dataset.kind = kind;
    this.message.hidden = !text;
    if (text) this.timer = window.setTimeout(() => this.say(''), kind === 'warn' ? 9000 : 4500);
  }
}

export interface BottomActions {
  setTool(tool: ToolId): void; setDrag(mode: MoveMode): void; setGizmo(mode: GizmoMode): void; toggleSnap(): void;
  command(text: string): void; voiceStart(hold: boolean): void; voiceStop(): void; voiceCancel(): void;
}

/** Undo, tools, units and the command line. */
export class BottomBar {
  readonly root = el('nav', 'bottombar');
  readonly input = el('input');
  private readonly tools: ReturnType<typeof segments<ToolId>>;
  private readonly gizmo: ReturnType<typeof segments<GizmoMode>>;
  private readonly drag: HTMLButtonElement;
  private readonly snap: HTMLButtonElement;
  private readonly mic: HTMLButtonElement;
  private readonly cancel: HTMLButtonElement;
  private readonly level = el('span', 'level');
  private dragMode: MoveMode = 'ground';
  private past: string[] = [];
  private at = 0;

  constructor(studio: Studio, private readonly actions: BottomActions) {
    this.root.setAttribute('aria-label', 'Tools');
    const undo = button('Undo', 'Undo (Ctrl+Z)', studio.undo);
    const redo = button('Redo', 'Redo (Ctrl+Y)', studio.redo);
    this.tools = segments<ToolId>('Tool', [['select', 'Select'], ['wire', 'Wire'], ['wall', 'Wall'], ['sketch', 'Shape'], ['measure', 'Measure']], actions.setTool);
    this.gizmo = segments<GizmoMode>('Handles', [['move', 'Move'], ['turn', 'Turn'], ['size', 'Size']], actions.setGizmo);
    this.drag = button('', 'How dragging moves a part: along the ground (G), upright (V), or push and pull (B)', () => {
      const i = DRAGS.findIndex(([mode]) => mode === this.dragMode);
      actions.setDrag(DRAGS[(i + 1) % DRAGS.length][0]);
    });
    this.snap = button('Snap', 'Catch edges, centres and the grid', actions.toggleSnap);
    const units = button('', 'Change the units', () => studio.setProject({ units: UNITS[(UNITS.indexOf(studio.project.units) + 1) % UNITS.length] }, 'Change units'));
    this.mic = button('Speak', 'Click and speak, or hold while speaking (hold Space)', () => {});
    this.mic.classList.add('primary', 'mic');
    this.cancel = button('Cancel', 'Throw this recording away', actions.voiceCancel);
    this.cancel.hidden = true;
    this.bindMic();
    this.input.type = 'text';
    this.input.placeholder = 'Type or say what you want, such as "add an ESP32"';
    this.input.setAttribute('aria-label', 'Command');
    this.input.addEventListener('keydown', this.key);
    this.root.append(
      el('div', 'segments', '', undo, redo), this.tools.root, this.gizmo.root, el('div', 'segments', '', this.drag, this.snap, units),
      el('div', 'console', '', this.input, this.cancel, this.mic),
    );
    this.mic.append(this.level);
    const { history } = studio.store;
    const refresh = (): void => {
      undo.disabled = !history.canUndo;
      redo.disabled = !history.canRedo;
    };
    history.onChange.add(refresh);
    refresh();
    const project = (): void => {
      units.textContent = studio.project.units;
      const { workspace } = studio.project;
      const [, wire, wall] = this.tools.root.children;
      (wire as HTMLElement).hidden = workspace !== 'electronics';
      (wall as HTMLElement).hidden = workspace !== 'architecture';
    };
    studio.store.onProject(project);
    project();
  }

  setTool(tool: ToolId): void { this.tools.set(tool); }
  setGizmo(mode: GizmoMode): void { this.gizmo.set(mode); }
  setSnap(on: boolean): void { this.snap.setAttribute('aria-pressed', String(on)); }

  setDrag(mode: MoveMode): void {
    this.dragMode = mode;
    this.drag.textContent = DRAGS.find(([id]) => id === mode)![1];
  }

  setVoice(state: VoiceState, level: number): void {
    const text = { off: 'Speak', loading: 'Wait…', listening: 'Listening', thinking: 'Thinking…' }[state];
    if (this.mic.firstChild?.textContent !== text) this.mic.firstChild!.textContent = text;
    this.mic.setAttribute('aria-pressed', String(state === 'listening'));
    this.cancel.hidden = state === 'off';
    this.level.style.transform = `scaleX(${state === 'listening' ? level : 0})`;
  }

  /** A short press toggles listening. Holding the button listens until it is let go. */
  private bindMic(): void {
    let pressedAt = 0;
    let handled = false;
    this.mic.addEventListener('pointerdown', () => {
      pressedAt = performance.now();
      handled = false;
      window.setTimeout(() => {
        if (pressedAt && !handled) { handled = true; this.actions.voiceStart(true); }
      }, 350);
    });
    const end = (): void => {
      if (pressedAt && handled) this.actions.voiceStop();
      pressedAt = 0;
    };
    this.mic.addEventListener('pointerup', end);
    this.mic.addEventListener('pointerleave', end);
    this.mic.addEventListener('click', () => {
      if (handled) { handled = false; return; }
      if (this.mic.getAttribute('aria-pressed') === 'true') this.actions.voiceStop();
      else this.actions.voiceStart(false);
    });
  }

  private key = (event: KeyboardEvent): void => {
    event.stopPropagation();
    if (event.key === 'Enter' && this.input.value.trim()) {
      const text = this.input.value.trim();
      this.past.push(text);
      this.at = this.past.length;
      this.input.value = '';
      this.actions.command(text);
    } else if (event.key === 'Escape') this.input.blur();
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      this.at = Math.min(this.past.length, Math.max(0, this.at + (event.key === 'ArrowUp' ? -1 : 1)));
      this.input.value = this.past[this.at] ?? '';
      event.preventDefault();
    }
  };
}
