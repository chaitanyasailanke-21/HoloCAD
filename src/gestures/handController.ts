import * as THREE from 'three';
import { GESTURE, TRACKING } from '../config';
import type { ProjectStore } from '../core/store';
import type { AxisName } from '../geometry/transforms';
import type { EntityLayer } from '../scene/entityLayer';
import type { Picker } from '../scene/picker';
import type { Viewport } from '../scene/viewport';
import type { DragTool } from '../tools/dragTool';
import type { ScreenBox } from '../tools/mouseTool';
import type { PointerTool } from '../tools/pointerTool';
import { TransformSession } from '../tools/transformSession';
import type { HandPipeline, TrackedHand } from '../tracking/handPipeline';
import type { Panel, PanelDrag, PanelManager, Zone } from '../ui/panels';
import { ABSENT, stepHand, type HandEvent, type HandInput, type HandState } from './handMachine';
import { PalmWatcher, type PalmInput } from './palms';
import { TwoHandGesture, type PairPose } from './twoHand';

/** What a hand is pointing at. */
type Aim =
  | { readonly kind: 'button'; readonly node: HTMLElement }
  | { readonly kind: 'slider'; readonly node: HTMLInputElement }
  | { readonly kind: 'panel'; readonly panel: Panel; readonly zone: Zone }
  | { readonly kind: 'scroll'; readonly node: HTMLElement; readonly panel: Panel | null }
  | { readonly kind: 'part'; readonly id: string }
  | { readonly kind: 'space' }
  | { readonly kind: 'tool' }
  | { readonly kind: 'nothing' };

/** What a closed hand is doing. 'spent' means it must open before it can act again. */
type Action =
  | { readonly kind: 'none' } | { readonly kind: 'spent' } | { readonly kind: 'part' } | { readonly kind: 'orbit' } | { readonly kind: 'tool' } | { readonly kind: 'two' }
  | { readonly kind: 'panel'; readonly drag: PanelDrag }
  | { readonly kind: 'scroll'; readonly node: HTMLElement }
  | { readonly kind: 'slider'; readonly node: HTMLInputElement };

const NONE: Action = { kind: 'none' };
const SPENT: Action = { kind: 'spent' };
const NOTHING: Aim = { kind: 'nothing' };
const SPACE: Aim = { kind: 'space' };
const TOOL: Aim = { kind: 'tool' };
const CLICKABLE = 'button, a, select, input, textarea, [data-entity], [data-wire]';

/** One hand as the rest of the app sees it: gesture state plus a drawn cursor. */
export class HandPointer {
  state: HandState = ABSENT;
  /** Drawn cursor, 0 to 1. Follows the tracked cursor smoothly at screen rate. */
  x = 0.5;
  y = 0.5;
  /** 0 = open, 1 = pinched. */
  closeness = 0;
  label = '';
  aim: Aim = NOTHING;
  pressed: Aim = NOTHING;
  action: Action = NONE;
  hovered: HTMLElement | null = null;
  /** This pinch began while a selection box was showing. */
  boxPress = false;
  lastX = 0;
  lastY = 0;
  readonly pickPoint = new THREE.Vector3();
  readonly grabPoint = new THREE.Vector3();
  readonly input: HandInput = { status: 'absent', pinch: 1, x: 0, y: 0, target: null, grabbable: false, now: 0 };

  constructor(readonly hand: TrackedHand) {}

  get steady(): boolean {
    return this.state.kind === 'grabbing' && this.state.openSince === null;
  }
}

export interface HandDeps {
  pipeline: HandPipeline; viewport: Viewport; store: ProjectStore; layer: EntityLayer; picker: Picker; drag: DragTool; panels: PanelManager;
  tool(): PointerTool | null;
  /** Turning is limited to this axis, or follows the view when null. */
  axisLock(): AxisName | null;
  menuEnabled(): boolean;
  menu(x: number, y: number): void;
  selectBox(box: ScreenBox, add: boolean): void;
  showBox(box: ScreenBox | null, hint?: string): void;
  dropped(x: number, y: number): boolean;
  dragging(on: boolean, x: number, y: number): void;
  refused(message: string): void;
}

/** Two hands working together on one thing. */
interface Pair {
  readonly gesture: TwoHandGesture;
  readonly update: (dx: number, dy: number) => string;
  readonly end: () => void;
}

/** Connects tracked hands to the scene, panels and buttons, through the state machines. */
export class HandController {
  readonly pointers: readonly [HandPointer, HandPointer];
  /** Live text for a two-hand action, such as "Size 120%". */
  readout = '';
  readonly palms = new PalmWatcher();
  private readonly events: HandEvent[] = [];
  private pausedValue = false;
  private lastFrame = 0;
  private pair: Pair | null = null;
  private readonly pose: PairPose = { ax: 0, ay: 0, bx: 0, by: 0 };
  private readonly palmInputs: [PalmInput, PalmInput];

  constructor(private readonly deps: HandDeps) {
    this.pointers = [new HandPointer(deps.pipeline.left), new HandPointer(deps.pipeline.right)];
    const blank = (): PalmInput => ({ seen: false, open: false, x: 0, y: 0, pinching: false, overUi: false });
    this.palmInputs = [blank(), blank()];
  }

  /** While paused (calibration) hands are drawn but control nothing. */
  set paused(value: boolean) {
    this.pausedValue = value;
    if (value) this.releaseAll();
  }

  get anyHand(): boolean {
    return this.pointers.some((pointer) => pointer.hand.status !== 'absent');
  }

  get busy(): boolean {
    return this.pair !== null || this.pointers.some((pointer) => pointer.action.kind !== 'none' && pointer.action.kind !== 'spent');
  }

  releaseAll(): void {
    for (const pointer of this.pointers) {
      pointer.input.status = 'absent';
      this.step(pointer);
    }
    this.palms.clear();
    this.deps.showBox(null);
  }

  /** Runs once per tracking update: works out targets and advances each state machine. */
  update(now: number): void {
    const { start, open } = this.deps.pipeline.settings.pinch;
    // When drawing stalls, the cursor catches up here, so aiming never lags behind the hand.
    if (performance.now() - this.lastFrame > 60) this.frame(1000);
    for (const pointer of this.pointers) {
      const { hand, input } = pointer;
      if (pointer.state.kind === 'absent' && hand.status === 'tracked') {
        pointer.x = hand.x;
        pointer.y = hand.y;
      }
      pointer.closeness = Math.min(1, Math.max(0, (open - hand.pinch) / (open - start)));
      if (this.pausedValue) continue;
      input.status = hand.status;
      input.pinch = hand.pinch;
      input.x = hand.x;
      input.y = hand.y;
      input.now = now;
      if (pointer.state.kind === 'pointing' || pointer.state.kind === 'absent') this.lookUnder(pointer);
      this.step(pointer);
    }
    if (!this.pausedValue) this.watchPalms(now);
  }

  /** Runs once per drawn frame. Returns true while a cursor is still catching up. */
  frame(dtMs: number): boolean {
    this.lastFrame = performance.now();
    const follow = 1 - Math.exp(-dtMs / TRACKING.renderFollowMs);
    let moving = false;
    for (const pointer of this.pointers) {
      const { hand } = pointer;
      if (hand.status === 'absent') continue;
      const dx = hand.x - pointer.x;
      const dy = hand.y - pointer.y;
      if (Math.abs(dx) + Math.abs(dy) > 0.0002) {
        pointer.x += dx * follow;
        pointer.y += dy * follow;
        moving = true;
      }
      // Freeze as soon as the fingers start to open, so letting go never nudges anything.
      if (pointer.action.kind === 'tool' ? hand.status === 'tracked' : pointer.steady) this.carry(pointer);
    }
    if (this.pair && this.pointers.every((pointer) => pointer.steady && pointer.hand.status === 'tracked')) {
      const change = this.pair.gesture.update(this.readPose());
      this.readout = this.pair.update(change.dx, change.dy);
    }
    return moving;
  }

  /** Continues whatever one closed hand is doing. */
  private carry(pointer: HandPointer): void {
    const { viewport, drag } = this.deps;
    const { action, x, y, hand } = pointer;
    const px = x * viewport.width;
    const py = y * viewport.height;
    switch (action.kind) {
      case 'part':
        drag.move(hand.side, x, y, hand.scale);
        this.deps.dragging(true, x, y);
        break;
      case 'orbit':
        viewport.orbit(x - pointer.lastX, y - pointer.lastY);
        break;
      case 'tool':
        this.deps.tool()?.move(x, y);
        break;
      case 'panel':
        action.drag.move(px, py);
        break;
      case 'scroll':
        action.node.scrollTop -= (y - pointer.lastY) * viewport.height * 1.6;
        break;
      case 'slider':
        this.slide(action.node, px);
        break;
      default:
        return;
    }
    pointer.lastX = x;
    pointer.lastY = y;
  }

  private slide(node: HTMLInputElement, px: number): void {
    const box = node.getBoundingClientRect();
    const min = Number(node.min || 0);
    const max = Number(node.max || 100);
    const share = Math.min(1, Math.max(0, (px - box.left - 12) / (box.width - 24)));
    const value = String(min + share * (max - min));
    if (node.value === value) return;
    node.value = value;
    node.dispatchEvent(new Event('input', { bubbles: true }));
  }

  private readPose(): PairPose {
    const [a, b] = this.pointers;
    const { width, height } = this.deps.viewport;
    this.pose.ax = a.x * width;
    this.pose.ay = a.y * height;
    this.pose.bx = b.x * width;
    this.pose.by = b.y * height;
    return this.pose;
  }

  private lookUnder(pointer: HandPointer): void {
    const { input, hand } = pointer;
    const { viewport, picker, layer, panels, tool } = this.deps;
    pointer.aim = NOTHING;
    if (hand.status !== 'absent') {
      const px = pointer.x * viewport.width;
      const py = pointer.y * viewport.height;
      const under = document.elementFromPoint(px, py);
      const control = under?.closest<HTMLElement>(CLICKABLE);
      if (control instanceof HTMLInputElement && control.type === 'range') pointer.aim = { kind: 'slider', node: control };
      else if (control && !(control as HTMLButtonElement).disabled) pointer.aim = { kind: 'button', node: control };
      else if (under === viewport.renderer.domElement) {
        const active = tool();
        if (active) {
          pointer.aim = TOOL;
          if (this.pointers.find((other) => other !== pointer)!.action.kind !== 'tool') active.hover(pointer.x, pointer.y, GESTURE.reachPx);
        } else {
          const id = picker.pick(pointer.x, pointer.y, GESTURE.reachPx);
          pointer.aim = id === null ? SPACE : { kind: 'part', id };
          pointer.pickPoint.copy(picker.point);
        }
      } else {
        const at = panels.at(px, py);
        const scroller = under?.closest<HTMLElement>('[data-scroll], .panel-body') ?? null;
        if (at && at.zone !== 'body') pointer.aim = { kind: 'panel', panel: at.panel, zone: at.zone };
        else if (scroller) pointer.aim = { kind: 'scroll', node: scroller, panel: at?.panel ?? null };
      }
    }
    const { aim } = pointer;
    input.target = aim.kind === 'nothing' ? null : aim.kind === 'part' ? aim.id : aim.kind;
    input.grabbable = aim.kind !== 'nothing' && aim.kind !== 'button';
    layer.setHover(hand.side, aim.kind === 'part' ? aim.id : null);
    this.markHover(pointer, aim.kind === 'button' || aim.kind === 'slider' ? aim.node : null);
  }

  private markHover(pointer: HandPointer, node: HTMLElement | null): void {
    if (pointer.hovered === node) return;
    const previous = pointer.hovered;
    pointer.hovered = node;
    if (previous && !this.pointers.some((other) => other.hovered === previous)) previous.classList.remove('hand-hover');
    node?.classList.add('hand-hover');
  }

  private step(pointer: HandPointer): void {
    this.events.length = 0;
    pointer.state = stepHand(pointer.state, pointer.input, this.deps.pipeline.settings.pinch, this.events);
    for (const event of [...this.events]) this.handle(pointer, event);
    if (pointer.state.kind === 'absent') {
      if (pointer.action.kind === 'tool') this.deps.tool()?.cancel();
      pointer.action = NONE;
      this.markHover(pointer, null);
      this.deps.layer.setHover(pointer.hand.side, null);
    } else if (pointer.state.kind === 'pointing') pointer.action = NONE;
    pointer.label = this.describe(pointer);
  }

  private handle(pointer: HandPointer, event: HandEvent): void {
    const { pressed } = pointer;
    switch (event.type) {
      case 'press':
        pointer.boxPress = this.palms.box !== null;
        pointer.pressed = pointer.aim;
        pointer.grabPoint.copy(pointer.pickPoint);
        pointer.lastX = pointer.x;
        pointer.lastY = pointer.y;
        if (pointer.pressed.kind === 'button') pointer.pressed.node.classList.add('hand-press');
        if (pointer.pressed.kind === 'tool') {
          pointer.action = { kind: 'tool' };
          this.deps.tool()?.down(pointer.x, pointer.y, GESTURE.reachPx);
        }
        break;
      case 'pressEnd':
        if (pressed.kind === 'button') pressed.node.classList.remove('hand-press');
        break;
      case 'click':
        if (this.confirmBox(pointer)) break;
        if (pointer.action.kind === 'spent') break;
        if (pressed.kind === 'button') press(pressed.node);
        else if (pressed.kind === 'part') this.deps.store.select([pressed.id]);
        else if (pressed.kind === 'space') this.deps.store.select([]);
        else if (pressed.kind === 'tool') this.deps.tool()?.up(pointer.x, pointer.y);
        break;
      case 'grabStart':
        if (this.confirmBox(pointer)) break;
        if (pointer.action.kind !== 'spent') this.grab(pointer);
        break;
      case 'grabEnd':
        this.letGo(pointer, event.reason);
        break;
    }
  }

  private grab(pointer: HandPointer): void {
    const { deps } = this;
    const { pressed, hand } = pointer;
    const other = this.pointers.find((item) => item !== pointer)!;
    if (other.state.kind === 'grabbing' && this.startPair(pointer, other)) return;
    const px = pointer.x * deps.viewport.width;
    const py = pointer.y * deps.viewport.height;
    switch (pressed.kind) {
      case 'part':
        pointer.action = deps.drag.begin(hand.side, pressed.id, pointer.grabPoint, pointer.x, pointer.y, hand.scale) ? { kind: 'part' } : SPENT;
        break;
      case 'space': pointer.action = { kind: 'orbit' }; break;
      case 'panel': pointer.action = { kind: 'panel', drag: deps.panels.drag(pressed.panel, pressed.zone, px, py) }; break;
      case 'scroll': pointer.action = { kind: 'scroll', node: pressed.node }; break;
      case 'slider':
        pointer.action = { kind: 'slider', node: pressed.node };
        this.slide(pressed.node, px);
        break;
      default: break;
    }
  }

  private letGo(pointer: HandPointer, reason: 'released' | 'lost'): void {
    const { deps } = this;
    const { action, x, y } = pointer;
    pointer.action = NONE;
    switch (action.kind) {
      case 'part':
        // Whether released or lost, the part stays exactly where it is. Only a real release can delete.
        deps.dragging(false, x, y);
        if (reason === 'released' && deps.dropped(x, y)) deps.drag.cancel();
        else deps.drag.end(pointer.hand.side);
        break;
      case 'panel': action.drag.end(x * deps.viewport.width, y * deps.viewport.height); break;
      case 'slider': action.node.dispatchEvent(new Event('change', { bubbles: true })); break;
      case 'tool':
        if (reason === 'released') deps.tool()?.up(x, y);
        else deps.tool()?.cancel();
        break;
      case 'two': this.endPair(pointer); break;
      default: break;
    }
  }

  // Two hands ----------------------------------------------------------------

  private startPair(pointer: HandPointer, other: HandPointer): boolean {
    const a = pointer.pressed;
    const b = other.pressed;
    const panelOf = (aim: Aim): Panel | null => (aim.kind === 'panel' || aim.kind === 'scroll' ? aim.panel : null);
    const inScene = (aim: Aim): boolean => aim.kind === 'part' || aim.kind === 'space';
    const panel = panelOf(a);
    let make: ((gesture: TwoHandGesture) => Pick<Pair, 'update' | 'end'> | null) | null = null;
    if (panel && panel === panelOf(b)) make = (gesture) => this.pairPanel(panel, gesture);
    else if (inScene(a) && inScene(b)) make = (gesture) => (this.deps.store.selection.size ? this.pairObject(gesture) : this.pairView(gesture));
    if (!make || other.action.kind === 'spent') return false;
    // The first hand's own action ends cleanly before both hands take over.
    this.letGo(other, 'lost');
    const gesture = new TwoHandGesture(this.readPose());
    const handlers = make(gesture);
    if (!handlers) {
      other.action = pointer.action = SPENT;
      return true;
    }
    this.pair = { gesture, ...handlers };
    pointer.action = other.action = { kind: 'two' };
    return true;
  }

  private endPair(released: HandPointer): void {
    this.pair?.end();
    this.pair = null;
    this.readout = '';
    for (const pointer of this.pointers) if (pointer !== released && pointer.action.kind === 'two') pointer.action = SPENT;
  }

  private pairPanel(panel: Panel, gesture: TwoHandGesture): Pick<Pair, 'update' | 'end'> | null {
    const drag = this.deps.panels.twoHandDrag(panel);
    if (!drag) {
      this.deps.refused('Pull the panel away from the side first, then use two hands.');
      return null;
    }
    return {
      update: (dx, dy) => {
        const { factor, degrees, mode } = gesture.change;
        drag.update(factor, degrees, dx, dy);
        return mode === 'scale' ? `Panel ${Math.round(factor * 100)}%` : mode === 'turn' ? `Panel ${degrees.toFixed(0)}°` : 'Moving panel';
      },
      end: () => drag.end(),
    };
  }

  private pairObject(gesture: TwoHandGesture): Pick<Pair, 'update' | 'end'> | null {
    const session = new TransformSession(this.deps.store);
    if (session.empty) {
      this.deps.refused('The selected part is locked. Unlock it first.');
      return null;
    }
    const { axis, sign } = this.turnAxis();
    return {
      update: () => {
        const { mode, factor, degrees } = gesture.change;
        if (mode === 'undecided') return 'Spread to resize, or turn';
        if (mode === 'scale') {
          if (!session.resizable) return 'This part keeps its real size';
          try {
            session.update({ factor });
          } catch {
            return 'At its size limit';
          }
          return `Size ${Math.round(factor * 100)}%`;
        }
        session.update({ axis, degrees: degrees * sign });
        return `${(degrees * sign).toFixed(0)}° around ${axis.toUpperCase()}`;
      },
      end: () => session.commit(gesture.change.mode === 'turn' ? 'Rotate with two hands' : 'Resize with two hands'),
    };
  }

  /** The locked axis, or the main axis that points most toward the viewer. */
  private turnAxis(): { axis: AxisName; sign: 1 | -1 } {
    const forward = this.deps.viewport.camera.getWorldDirection(new THREE.Vector3());
    const limit = this.deps.store.single?.axis;
    const locked = this.deps.axisLock() ?? (limit && limit !== 'free' ? limit : null);
    const axis = locked ?? (['x', 'y', 'z'] as const).reduce((best, name) => (Math.abs(forward[name]) > Math.abs(forward[best]) ? name : best), 'y');
    return { axis, sign: forward[axis] >= 0 ? 1 : -1 };
  }

  private pairView(gesture: TwoHandGesture): Pick<Pair, 'update' | 'end'> {
    const { viewport } = this.deps;
    let factor = 1;
    let x = 0;
    let y = 0;
    return {
      update: (dx, dy) => {
        const zoom = gesture.change.factor / factor;
        if (zoom !== 1) viewport.zoom(zoom);
        viewport.pan((dx - x) / viewport.width, (dy - y) / viewport.height);
        factor = gesture.change.factor;
        x = dx;
        y = dy;
        return factor === 1 ? 'Moving view' : `Zoom ${Math.round(factor * 100)}%`;
      },
      end: () => {},
    };
  }

  // Open palms ---------------------------------------------------------------

  private watchPalms(now: number): void {
    const { deps } = this;
    const active = this.pair !== null || deps.tool() !== null;
    this.pointers.forEach((pointer, i) => {
      const input = this.palmInputs[i];
      input.seen = pointer.hand.status !== 'absent';
      input.open = pointer.hand.openPalm && !active;
      input.x = pointer.hand.x;
      input.y = pointer.hand.y;
      input.pinching = pointer.state.kind !== 'pointing';
      // Hovering over a part you have not chosen usually means you are about to grab it.
      const { aim } = pointer;
      input.overUi = aim.kind !== 'space' && !(aim.kind === 'part' && this.deps.store.selection.has(aim.id));
    });
    for (const event of this.palms.update(this.palmInputs, now)) {
      if (event.type === 'menu' && deps.menuEnabled()) deps.menu(event.x * deps.viewport.width, event.y * deps.viewport.height);
    }
    if (this.palms.box) deps.showBox(this.palms.box, 'Pinch with one hand to select');
    else if (this.boxShown) deps.showBox(null);
    this.boxShown = this.palms.box !== null;
  }
  private boxShown = false;

  /**
   * One hand pinching while the other stays open accepts the box. Both hands pinching
   * means a two-hand resize or turn, so the box is dropped and the pinch goes on as usual.
   */
  private confirmBox(pointer: HandPointer): boolean {
    if (!pointer.boxPress) return false;
    const { box } = this.palms;
    const other = this.pointers.find((item) => item !== pointer)!;
    this.palms.clear();
    this.deps.showBox(null);
    this.pointers[0].boxPress = this.pointers[1].boxPress = false;
    if (!box || (other.state.kind !== 'pointing' && other.state.kind !== 'waitOpen')) return false;
    this.deps.selectBox(box, false);
    pointer.action = SPENT;
    return true;
  }

  private describe(pointer: HandPointer): string {
    if (pointer.hand.status === 'held') return 'Hand lost, holding';
    switch (pointer.state.kind) {
      case 'absent': return '';
      case 'waitOpen': return 'Open your fingers';
      case 'pointing':
        switch (pointer.aim.kind) {
          case 'button': return `Pinch to press ${pointer.aim.node.getAttribute('aria-label') ?? (pointer.aim.node.textContent ?? '').slice(0, 40)}`;
          case 'part': return 'Pinch and hold to grab';
          case 'slider': return 'Pinch and slide';
          case 'panel': return pointer.aim.zone === 'title' ? 'Pinch to move the panel' : 'Pinch to resize the panel';
          case 'scroll': return 'Pinch and pull to scroll';
          case 'tool': return 'Pinch to use the tool';
          default: return 'Pointing';
        }
      case 'closing': return 'Pinching';
      case 'pinched': return 'Pinch';
      case 'grabbing':
        switch (pointer.action.kind) {
          case 'part': return 'Moving';
          case 'orbit': return 'Turning the view';
          case 'panel': return 'Moving the panel';
          case 'scroll': return 'Scrolling';
          case 'slider': return 'Sliding';
          case 'tool': return 'Drawing';
          case 'two': return this.readout || 'Two hands';
          default: return 'Open your fingers';
        }
    }
  }
}

/** A pinch on a control does what a click would do. */
function press(node: HTMLElement): void {
  if (node instanceof HTMLSelectElement) {
    // Lists cannot be opened by script, so each pinch moves to the next choice.
    node.selectedIndex = (node.selectedIndex + 1) % node.options.length;
    node.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  if (node instanceof HTMLElement) node.focus({ preventScroll: true });
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}
