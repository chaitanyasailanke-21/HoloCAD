import * as THREE from 'three';
import { VIEW } from './config';
import { ProjectStore } from './core/store';
import { HandSystem } from './gestures/handSystem';
import { worldBounds } from './geometry/entityGeometry';
import { Annotations } from './scene/annotations';
import { EntityLayer } from './scene/entityLayer';
import { FrameLoop } from './scene/frameLoop';
import { Picker } from './scene/picker';
import { Viewport } from './scene/viewport';
import { WireLayer } from './scene/wireLayer';
import { loadPreferences, savePreferences } from './storage/preferences';
import { CommandRunner } from './studio/commands';
import { Files } from './studio/files';
import { Studio } from './studio/studio';
import type { MoveMode } from './tools/dragMath';
import { DragTool } from './tools/dragTool';
import { SketchTool, WallTool } from './tools/drawTools';
import { Gizmo, type GizmoMode } from './tools/gizmo';
import { MeasureTool } from './tools/measureTool';
import { MouseTool, type ScreenBox } from './tools/mouseTool';
import type { PointerTool, ToolId } from './tools/pointerTool';
import { WireTool } from './tools/wireTool';
import { AssistantPanel } from './ui/assistantPanel';
import { BottomBar, TopBar } from './ui/bars';
import { Dialogs } from './ui/dialog';
import { ChecksView, exportPanel, HistoryView, NotesView, OutlineView, PartsListView, PinTableView, PlanView, SchematicView, type LiveView } from './ui/documentPanels';
import { el } from './ui/dom';
import { helpPanel } from './ui/helpPanel';
import { LibraryPanel } from './ui/libraryPanel';
import { Onboarding } from './ui/onboarding';
import { PanelManager } from './ui/panels';
import { ProjectsPanel } from './ui/projectsPanel';
import { PropertiesPanel } from './ui/propertiesPanel';
import { RadialMenu, type MenuItem } from './ui/radialMenu';
import { settingsPanel, viewPanel } from './ui/viewPanel';
import { VoiceInput } from './voice/voiceInput';

/** Builds every part of the studio and connects them. */
export class App {
  readonly store = new ProjectStore();
  readonly studio: Studio;
  readonly viewport: Viewport;
  readonly hands: HandSystem;
  readonly files: Files;
  readonly runner: CommandRunner;
  readonly voice: VoiceInput;
  readonly loop = new FrameLoop();
  private readonly prefs = loadPreferences();
  private readonly layer: EntityLayer;
  private readonly wires: WireLayer;
  private readonly drag: DragTool;
  private readonly gizmo: Gizmo;
  private readonly measure: MeasureTool;
  private readonly tools: Record<Exclude<ToolId, 'select'>, PointerTool>;
  private readonly annotations: Annotations;
  private readonly panels: PanelManager;
  private readonly top: TopBar;
  private readonly bottom: BottomBar;
  private readonly dialogs = new Dialogs();
  private readonly radial = new RadialMenu();
  private readonly assistant: AssistantPanel;
  private readonly onboarding: Onboarding;
  private readonly trash = el('div', 'trash', 'Drop here to delete');
  private readonly host: HTMLElement;
  private toolId: ToolId = 'select';
  private lastWorkspace: string;
  private slowSince = 0;
  private quality = 3;

  constructor(host: HTMLElement) {
    this.host = host;
    const stage = el('main', 'viewport');
    host.append(stage);
    this.viewport = new Viewport(stage, this.loop.request);
    const { viewport, store } = this;
    this.layer = new EntityLayer(store, viewport.invalidate);
    this.wires = new WireLayer(store, this.layer, viewport);
    viewport.scene.add(this.layer.root, this.wires.root);
    const picker = new Picker(viewport, this.layer, this.wires);
    this.studio = new Studio(store, viewport, this.layer, this.wires, (text, kind) => this.say(text, kind));
    const { studio } = this;
    studio.confirm = this.dialogs.confirm;
    this.lastWorkspace = store.project.workspace;

    this.drag = new DragTool(viewport, store);
    this.drag.onRefused = (message) => this.say(message, 'warn');
    this.gizmo = new Gizmo(viewport, store, () => this.prefs.snap);
    this.measure = new MeasureTool(viewport, picker, this.layer, this.wires, () => {});
    const wall = new WallTool(viewport, picker, () => store.project, () => ({ floor: studio.floor, height: studio.elevation }), (from, to) => studio.addWall(from, to));
    const sketch = new SketchTool(viewport, picker, () => (store.project.workspace === 'architecture' ? 100 : this.prefs.grid), (points) => { studio.addOutline(points); this.setTool('select'); });
    this.tools = { wire: new WireTool(this.wires, picker, (from, to) => studio.connect(from, to)), measure: this.measure, wall, sketch };
    this.annotations = new Annotations({ viewport, store, layer: this.layer, wires: this.wires, measure: this.measure, wall, sketch, readout: () => this.readout() });
    viewport.onDraw = this.annotations.draw;

    this.files = new Files(studio, () => this.measure.results);
    this.panels = new PanelManager(() => this.layout());
    this.top = new TopBar(studio, this.files, {
      projects: () => this.panels.toggle('projects'), export: () => this.panels.toggle('export'), settings: () => this.panels.toggle('settings'),
      panels: (at) => this.panelMenu(at), camera: () => this.toggleCamera(), maximise: () => this.maximise(),
    });
    this.voice = new VoiceInput(() => this.bottom.setVoice(this.voice.state, this.voice.level), (text) => void this.command(text), (message) => this.say(message, 'warn'));
    this.bottom = new BottomBar(studio, {
      setTool: (tool) => this.setTool(tool), setDrag: (mode) => this.setDrag(mode), setGizmo: (mode) => this.setGizmo(mode),
      toggleSnap: () => { this.prefs.snap = !this.prefs.snap; savePreferences(this.prefs); this.applyPreferences(); },
      command: (text) => void this.command(text), voiceStart: (hold) => void this.voice.start(hold), voiceStop: () => this.voice.stop(), voiceCancel: () => this.voice.cancel(),
    });
    this.assistant = new AssistantPanel(studio, (text) => void this.command(text));
    this.runner = new CommandRunner(studio, {
      propose: (proposal) => { this.assistant.propose(proposal); this.panels.open('assistant'); },
      answerPending: (yes) => (this.dialogs.answer(yes) ? (yes ? 'Confirmed.' : 'Cancelled.') : this.assistant.answer(yes)),
      openPanel: (id) => this.panels.open(id), openTemplate: (id) => this.files.openTemplate(id), exportAs: (format) => this.files.exportAs(format),
      save: () => this.files.save(), newProject: () => this.files.newProject(), setTool: (tool) => this.setTool(tool),
    });
    this.onboarding = new Onboarding({ camera: () => this.toggleCamera(), voice: () => void this.voice.start(), template: () => { this.panels.open('projects'); } }, () => {
      this.prefs.introduced = true;
      savePreferences(this.prefs);
    });

    const shared = {
      viewport, store, layer: this.layer, picker, drag: this.drag,
      tool: () => (this.toolId === 'select' ? null : this.tools[this.toolId]),
      menu: (x: number, y: number) => this.openMenu(x, y),
      selectBox: (box: ScreenBox, add: boolean) => this.selectBox(box, add),
      showBox: (box: ScreenBox | null, hint = '') => { this.annotations.box = box; this.annotations.boxHint = hint; viewport.invalidate(); },
      dropped: () => this.dropped(),
      dragging: (on: boolean, x: number, y: number) => this.showTrash(on, x, y),
    };
    new MouseTool({ ...shared, wires: this.wires, gizmo: this.gizmo });
    viewport.renderer.domElement.addEventListener('focus-part', (event) => studio.focus([(event as CustomEvent<string>).detail]));
    this.hands = new HandSystem({
      ...shared, loop: this.loop, panels: this.panels, say: (text, kind) => this.say(text, kind),
      axisLock: () => (this.prefs.turnAxis === 'auto' ? null : this.prefs.turnAxis), menuEnabled: () => this.prefs.palmMenu && !this.radial.open && !this.dialogs.open,
      skeleton: () => this.prefs.handSkeleton, cameraChanged: (state) => this.top.setCamera(state),
    });
    this.hands.debug.countParts = () => this.layer.count;

    this.trash.hidden = true;
    host.append(this.annotations.canvas, this.panels.left, this.panels.right, this.panels.floating, this.top.root, this.top.toast, this.bottom.root, this.trash, this.radial.root, this.dialogs.root, this.onboarding.root, ...this.hands.elements);
    this.buildPanels();

    store.onProject((project) => {
      if (project.workspace !== this.lastWorkspace) this.enterWorkspace();
      if (studio.floor >= project.floors.length) studio.floor = 0;
    });
    this.setTool('select');
    this.setDrag('ground');
    this.setGizmo('move');
    this.applyPreferences();
    this.enterWorkspace();
    this.loop.add(viewport.frame);
    this.loop.add(this.watchSpeed);
    this.loop.request();
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('beforeunload', (event) => { if (this.files.unsaved && store.project.entities.length) event.preventDefault(); });
    void this.begin();
    // Development only: lets automated checks feed simulated hands.
    if (import.meta.env.DEV) Object.assign(window, { __holocad: this });
  }

  private async begin(): Promise<void> {
    if (await this.files.recover()) this.say('Your unsaved work was brought back. Press Ctrl+S to keep it.');
    if (!this.prefs.introduced) this.onboarding.start();
  }

  private say(text: string, kind: 'info' | 'warn' = 'info'): void {
    if (kind === 'warn') this.runner?.noteRefusal(text);
    this.top.say(text, kind);
  }

  private async command(text: string): Promise<void> {
    this.say(`"${text}"`);
    const reply = await this.runner.run(text);
    this.assistant.show(text, reply);
    this.say(reply.text, reply.ok ? 'info' : 'warn');
  }

  private readout(): string {
    if (this.hands.controller.readout) return this.hands.controller.readout;
    if (this.gizmo.readout) return this.gizmo.readout;
    const names = { none: '', grid: 'On grid', face: 'Lined up', edge: 'Edges lined up', corner: 'Corners lined up' };
    return this.drag.activeOwner === null ? '' : names[this.drag.snapped];
  }

  // Panels -------------------------------------------------------------------

  private buildPanels(): void {
    const { panels, studio, files } = this;
    const library = new LibraryPanel(studio, files, this.prefs.recent, () => savePreferences(this.prefs));
    const properties = new PropertiesPanel(studio, files, () => void library.loadSaved());
    const projects = new ProjectsPanel(studio, files, () => panels.close('projects'));
    const view = viewPanel(studio);
    studio.onView = () => view.refresh();
    panels.add({ id: 'library', title: 'Library', dock: 'left', open: true, content: library.root });
    panels.add({ id: 'properties', title: 'Properties', dock: 'right', open: true, content: properties.root });
    const live = (id: string, title: string, content: LiveView, extra: { dock?: 'left' | 'right'; open?: boolean; width?: number; height?: number } = {}): void => {
      content.visible = () => panels.isOpen(id);
      panels.add({ id, title, content: content.root, onShow: content.refresh, ...extra });
      content.touch();
    };
    live('outline', 'Outline', new OutlineView(studio), { dock: 'left', open: true });
    panels.add({ id: 'assistant', title: 'Assistant', dock: 'right', open: true, content: this.assistant.root });
    live('schematic', 'Schematic', new SchematicView(studio), { width: 620, height: 440 });
    live('checks', 'Checks', new ChecksView(studio), { height: 480 });
    live('bom', 'Parts list', new PartsListView(studio), { width: 640 });
    live('pins', 'Pin table', new PinTableView(studio), { width: 520 });
    live('plan', 'Floor plan', new PlanView(studio), { width: 560, height: 460 });
    live('history', 'History', new HistoryView(studio), { width: 320 });
    live('notes', 'Notes', new NotesView(studio), { width: 400, height: 280 });
    panels.add({ id: 'view', title: 'View', width: 380, height: 520, content: view.root, onShow: view.refresh });
    panels.add({ id: 'camera', title: 'Camera', width: 312, height: 400, content: this.hands.cameraView });
    panels.add({ id: 'projects', title: 'Projects', width: 480, height: 540, content: projects.root, onShow: () => void projects.refresh() });
    panels.add({ id: 'export', title: 'Export', width: 420, height: 520, content: exportPanel(files) });
    panels.add({ id: 'help', title: 'Help', width: 460, height: 540, content: helpPanel() });
    panels.add({
      id: 'settings', title: 'Settings', width: 400, height: 540,
      content: settingsPanel(this.prefs, () => this.applyPreferences(), {
        calibrate: () => this.hands.calibrate(), resetLayout: () => panels.resetLayout(), introduction: () => this.onboarding.start(), numbers: () => this.hands.debug.toggle(),
      }),
    });
    if (panels.isOpen('outline')) panels.open('library');
    if (panels.isOpen('assistant')) panels.open('properties');
    if (panels.isOpen('projects')) void projects.refresh();
  }

  private panelMenu(at: HTMLElement): void {
    const ids: [string, string][] = [['library', 'Library'], ['outline', 'Outline'], ['properties', 'Properties'], ['assistant', 'Assistant'], ['schematic', 'Schematic'], ['checks', 'Checks'], ['bom', 'Parts list'], ['pins', 'Pin table'], ['plan', 'Floor plan'], ['view', 'View'], ['camera', 'Camera'], ['history', 'History'], ['notes', 'Notes'], ['help', 'Help']];
    const old = this.host.querySelector('.popover');
    if (old) return old.remove();
    const pop = el('div', 'popover', '', ...ids.map(([id, name]) => {
      const node = el('button', 'btn', name);
      node.type = 'button';
      node.setAttribute('aria-pressed', String(this.panels.isOpen(id)));
      node.addEventListener('click', () => { pop.remove(); this.panels.toggle(id); });
      return node;
    }));
    const box = at.getBoundingClientRect();
    pop.style.right = `${Math.max(8, window.innerWidth - box.right)}px`;
    pop.style.top = `${box.bottom + 6}px`;
    this.host.append(pop);
    window.setTimeout(() => window.addEventListener('pointerdown', (event) => { if (!pop.contains(event.target as Node) && !at.contains(event.target as Node)) pop.remove(); }, { once: true }));
  }

  private maximise(): void {
    this.host.classList.toggle('clean');
    this.layout();
  }

  /** Keeps the scene centred in the space the side panels leave. */
  private layout(): void {
    const clean = this.host.classList.contains('clean');
    const width = (side: HTMLElement): number => (clean || side.hidden ? 0 : side.offsetWidth);
    this.viewport.setInsets(width(this.panels.left), width(this.panels.right), 56, 60);
  }

  // Modes --------------------------------------------------------------------

  setTool(tool: ToolId): void {
    // The last tool's hint no longer applies.
    if (tool === 'select' && this.toolId !== 'select') this.top.say('');
    if (this.toolId !== 'select') this.tools[this.toolId].cancel();
    this.toolId = tool;
    this.bottom.setTool(tool);
    this.gizmo.enabled = tool === 'select';
    this.wires.wiring = tool === 'wire';
    this.wires.setHoveredPin(null);
    this.viewport.renderer.domElement.style.cursor = tool === 'select' ? '' : 'crosshair';
    if (tool !== 'select') this.say(`${this.tools[tool].hint} Press Q when done.`);
  }

  private setDrag(mode: MoveMode): void {
    this.drag.mode = mode;
    this.bottom.setDrag(mode);
  }

  private setGizmo(mode: GizmoMode): void {
    this.gizmo.mode = mode;
    this.bottom.setGizmo(mode);
  }

  private enterWorkspace(): void {
    const { workspace } = this.store.project;
    this.lastWorkspace = workspace;
    this.viewport.setWorkspace(workspace);
    if (this.store.project.entities.length) this.studio.focus([]);
    if ((this.toolId === 'wire' && workspace !== 'electronics') || (this.toolId === 'wall' && workspace !== 'architecture')) this.setTool('select');
    this.studio.onView?.();
  }

  private applyPreferences(): void {
    const { prefs } = this;
    this.drag.snap.enabled = prefs.snap;
    this.drag.snap.grid = prefs.grid;
    this.bottom.setSnap(prefs.snap);
    this.quality = prefs.quality === 'low' ? 0 : 3;
    this.applyQuality();
  }

  /** Steps: glow off, then fewer pixels, then no shadows. */
  private applyQuality(): void {
    this.viewport.setBloom(this.prefs.glow && this.quality >= 3 && this.studio.view.mode === 'hologram');
    this.viewport.setPixelRatio(this.quality >= 2 ? 2 : 1);
    this.viewport.setShadows(this.prefs.shadows && this.quality >= 1);
  }

  private glowMode = '';
  private watchSpeed = (now: number): boolean => {
    const { mode } = this.studio.view;
    if (mode !== this.glowMode) {
      this.glowMode = mode;
      this.applyQuality();
    }
    if (this.prefs.quality !== 'auto' || this.quality === 0 || document.hidden) return false;
    const fps = this.loop.fps(now);
    if (fps === 0 || fps >= 45) this.slowSince = 0;
    else if (this.slowSince === 0) this.slowSince = now;
    else if (now - this.slowSince > 2500) {
      this.quality--;
      this.slowSince = 0;
      this.applyQuality();
    }
    return false;
  };

  // Shared by mouse and hands ------------------------------------------------

  private toggleCamera(): void {
    if (!this.hands.running) this.panels.open('camera');
    this.hands.toggleCamera();
  }

  private selectBox(box: ScreenBox, add: boolean): void {
    const at = new THREE.Vector2();
    const center = new THREE.Vector3();
    const inside = this.store.project.entities.filter((entity) => {
      if (!this.layer.isVisible(entity)) return false;
      worldBounds(entity, this.store.project).getCenter(center);
      return this.viewport.toScreen(center, at) && at.x >= box.x0 && at.x <= box.x1 && at.y >= box.y0 && at.y <= box.y1;
    });
    this.store.select(inside.map((entity) => entity.id), add ? 'add' : 'set');
    this.say(inside.length ? `Selected ${this.store.selection.size} parts.` : 'No parts were inside the box.');
  }

  private overTrash(x: number, y: number): boolean {
    const box = this.trash.getBoundingClientRect();
    const px = x * this.viewport.width;
    const py = y * this.viewport.height;
    return !this.trash.hidden && px >= box.left && px <= box.right && py >= box.top && py <= box.bottom;
  }

  private overAtEnd = false;
  private showTrash(on: boolean, x: number, y: number): void {
    // The zone hides before the drop is handled, so remember where the drag ended.
    this.overAtEnd = this.overTrash(x, y);
    this.trash.hidden = !on;
    this.trash.classList.toggle('armed', on && this.overAtEnd);
  }

  private dropped(): boolean {
    if (!this.overAtEnd) return false;
    const ids = [...this.store.selection];
    window.setTimeout(() => void this.studio.remove(ids));
    return true;
  }

  private openMenu(x: number, y: number): void {
    const { studio, panels } = this;
    const { selection, project } = this.store;
    const show = (id: string) => (): void => panels.open(id);
    let items: MenuItem[];
    if (selection.size) {
      const { single } = this.store;
      items = [
        { label: 'Duplicate', run: () => studio.duplicate() }, { label: 'Turn 90°', run: () => studio.rotate('y', 90) },
        selection.size > 1 ? { label: 'Group', run: () => studio.group() } : { label: single?.locked ? 'Unlock' : 'Lock', run: () => studio.setLocked(!single?.locked) },
        { label: 'Properties', run: show('properties') }, { label: 'Look at', run: () => studio.focus() }, { label: 'Hide', run: () => studio.hide() }, { label: 'Mirror', run: () => studio.mirror('x') }, { label: 'Delete', run: () => void studio.remove() },
      ];
    } else {
      const add = (label: string, type: string): MenuItem => ({ label, run: () => studio.addPart(type) });
      const common: MenuItem[] = [{ label: 'Library', run: show('library') }, { label: 'Undo', run: studio.undo }, { label: 'Fit all', run: () => studio.focus([]) }];
      items = {
        machine: [add('Box', 'box'), add('Cylinder', 'cylinder'), add('Plate', 'plate'), { label: 'Shape', run: () => this.setTool('sketch') }, { label: 'Measure', run: () => this.setTool('measure') }, ...common],
        electronics: [add('ESP32', 'esp32-devkit'), add('Resistor', 'resistor'), add('LED', 'led'), { label: 'Wire', run: () => this.setTool('wire') }, { label: 'Schematic', run: show('schematic') }, ...common],
        architecture: [{ label: 'Wall', run: () => this.setTool('wall') }, add('Door', 'door'), add('Window', 'window'), add('Stairs', 'stairs'), { label: 'Plan', run: show('plan') }, ...common],
      }[project.workspace];
    }
    this.radial.show('Close', items, x, y);
  }

  // Keys ---------------------------------------------------------------------

  private onKeyUp = (event: KeyboardEvent): void => {
    if (event.key === ' ' && this.talking) {
      this.talking = false;
      this.voice.stop();
    }
  };
  private talking = false;

  private onKey = (event: KeyboardEvent): void => {
    const { studio } = this;
    const target = event.target as HTMLElement;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      const run: Record<string, () => unknown> = {
        z: () => (this.idle() ? (event.shiftKey ? studio.redo() : studio.undo()) : null), y: () => this.idle() && studio.redo(), s: () => this.files.save(), d: () => studio.duplicate(),
        g: () => (event.shiftKey ? studio.ungroup() : studio.group()), a: () => this.store.select(this.store.project.entities.map((entity) => entity.id)),
      };
      const typing = target.matches('input:not([type=range]), textarea');
      if (!run[key] || (typing && key !== 's')) return;
      run[key]();
      event.preventDefault();
      return;
    }
    if (event.altKey || (target.matches('input:not([type=range]), textarea, select') && key !== 'escape')) return;
    if (this.dialogs.open || !this.onboarding.root.hidden) {
      if (key === 'escape') { this.dialogs.answer(false); this.onboarding.close(); }
      return;
    }
    const onCanvas = target === this.viewport.renderer.domElement || target === document.body;
    if ((key === ' ' || key === 'tab' || key === 'enter' || key.startsWith('arrow') || key.startsWith('page')) && !onCanvas) return;
    const step = event.shiftKey ? VIEW.nudgeFine : this.store.project.workspace === 'architecture' ? VIEW.nudge * 10 : VIEW.nudge;
    const nudge = (x: number, y: number, z: number) => (): void => { if (this.idle() && this.store.selection.size) studio.move([x * step, y * step, z * step], undefined, 'Nudge'); };
    const run: Record<string, () => void> = {
      q: () => this.setTool('select'), w: () => { const { workspace } = this.store.project; if (workspace !== 'machine') this.setTool(workspace === 'architecture' ? 'wall' : 'wire'); }, e: () => this.setTool('sketch'), m: () => this.setTool('measure'),
      1: () => this.setGizmo('move'), 2: () => this.setGizmo('turn'), 3: () => this.setGizmo('size'),
      g: () => this.setDrag('ground'), v: () => this.setDrag('facing'), b: () => this.setDrag('depth'),
      f: () => studio.focus(), r: () => this.viewport.home(this.store.project.workspace), l: () => studio.setLocked(!this.store.selectedEntities.every((entity) => entity.locked)),
      h: () => this.toggleCamera(), c: () => this.hands.calibrate(), d: () => this.hands.debug.toggle(),
      delete: () => void studio.remove(), backspace: () => void studio.remove(), escape: () => this.escape(), enter: () => { if (this.toolId !== 'select') this.tools[this.toolId].finish?.(); },
      tab: () => this.maximise(), '/': () => this.bottom.input.focus(), '?': () => this.panels.toggle('help'),
      ' ': () => { if (!event.repeat) { this.talking = true; void this.voice.start(true); } },
      arrowleft: nudge(-1, 0, 0), arrowright: nudge(1, 0, 0), arrowup: nudge(0, 0, -1), arrowdown: nudge(0, 0, 1), pageup: nudge(0, 1, 0), pagedown: nudge(0, -1, 0),
    };
    if (!run[key]) return;
    run[key]();
    event.preventDefault();
  };

  private idle(): boolean {
    return this.drag.activeOwner === null && !this.hands.controller.busy;
  }

  /** Stops the innermost thing that is going on. */
  private escape(): void {
    if (this.radial.open) return this.radial.close();
    if (this.voice.state !== 'off') return this.voice.cancel();
    if (this.hands.calibrating) return this.hands.cancelCalibration();
    if (this.gizmo.cancel()) return;
    if (this.drag.activeOwner !== null) {
      this.drag.cancel();
      this.trash.hidden = true;
      return;
    }
    if (this.toolId !== 'select') {
      if (!this.tools[this.toolId].cancel()) this.setTool('select');
      return;
    }
    if (this.host.classList.contains('clean')) return this.maximise();
    this.store.select([]);
    this.wires.select(null);
  }
}

