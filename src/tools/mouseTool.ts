import * as THREE from 'three';
import type { ProjectStore } from '../core/store';
import type { EntityLayer } from '../scene/entityLayer';
import type { Picker } from '../scene/picker';
import type { Viewport } from '../scene/viewport';
import type { WireLayer } from '../scene/wireLayer';
import type { DragTool } from './dragTool';
import type { Gizmo } from './gizmo';
import type { PointerTool } from './pointerTool';

const CLICK_SLOP_PX = 4;

export interface ScreenBox { x0: number; y0: number; x1: number; y1: number }

export interface MouseDeps {
  viewport: Viewport; store: ProjectStore; layer: EntityLayer; wires: WireLayer; picker: Picker; drag: DragTool; gizmo: Gizmo;
  tool(): PointerTool | null;
  /** Right click without moving. */
  menu(x: number, y: number): void;
  selectBox(box: ScreenBox, add: boolean): void;
  showBox(box: ScreenBox | null): void;
  /** Returns true when the drop was used, for example by the delete zone. */
  dropped(x: number, y: number): boolean;
  dragging(on: boolean, x: number, y: number): void;
}

/**
 * Left-drag a part to move it, left-drag empty space to orbit, right-drag to pan, wheel
 * to zoom. Shift-click adds to the selection and Shift-drag draws a selection box.
 */
export class MouseTool {
  private readonly grabPoint = new THREE.Vector3();
  private pressedPart: string | null = null;
  private action: 'none' | 'part' | 'space' | 'box' | 'tool' = 'none';
  private startX = 0;
  private startY = 0;
  private dragging = false;
  private rightAt: { x: number; y: number } | null = null;

  constructor(private readonly deps: MouseDeps) {
    const canvas = deps.viewport.renderer.domElement;
    // Capture phase: decide "part or empty space" before the orbit controls react.
    canvas.addEventListener('pointerdown', this.down, { capture: true });
    canvas.addEventListener('pointermove', this.moveTo);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.cancel);
    canvas.addEventListener('pointerleave', () => deps.layer.setHover('mouse', null));
    canvas.addEventListener('dblclick', (event) => {
      if (deps.tool()) return;
      const id = deps.picker.pick(this.u(event), this.v(event));
      if (id) canvas.dispatchEvent(new CustomEvent('focus-part', { detail: id, bubbles: true }));
    });
    canvas.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (this.rightAt && Math.hypot(event.offsetX - this.rightAt.x, event.offsetY - this.rightAt.y) < CLICK_SLOP_PX) deps.menu(event.clientX, event.clientY);
    });
  }

  private down = (event: PointerEvent): void => {
    const { viewport, picker, gizmo, tool } = this.deps;
    if (event.button === 2) this.rightAt = { x: event.offsetX, y: event.offsetY };
    if (event.button !== 0) return;
    viewport.renderer.domElement.focus();
    this.startX = event.offsetX;
    this.startY = event.offsetY;
    this.dragging = false;
    const active = tool();
    if (active) {
      // Alt keeps the camera reachable while a tool is active.
      if (event.altKey) return;
      this.action = 'tool';
      active.down(this.u(event), this.v(event), 0);
      return this.capture(event);
    }
    if (gizmo.busy) return;
    this.pressedPart = picker.pick(this.u(event), this.v(event));
    if (this.pressedPart === null && !event.shiftKey) {
      this.action = 'space';
      return;
    }
    this.action = this.pressedPart === null ? 'box' : 'part';
    this.grabPoint.copy(picker.point);
    this.capture(event);
  };

  private capture(event: PointerEvent): void {
    this.deps.viewport.controls.enabled = false;
    this.deps.viewport.renderer.domElement.setPointerCapture(event.pointerId);
  }

  private moveTo = (event: PointerEvent): void => {
    const { viewport, layer, picker, drag, tool } = this.deps;
    const x = this.u(event);
    const y = this.v(event);
    if (this.action === 'tool') return tool()?.move(x, y);
    if (this.action === 'none') {
      if (event.buttons !== 0) return;
      const active = tool();
      active?.hover(x, y, 0);
      layer.setHover('mouse', active ? null : picker.pick(x, y));
      return;
    }
    const travelled = Math.hypot(event.offsetX - this.startX, event.offsetY - this.startY) >= CLICK_SLOP_PX;
    if (!this.dragging && !travelled) return;
    if (this.action === 'space') {
      this.dragging = true;
    } else if (this.action === 'box') {
      this.dragging = true;
      this.deps.showBox(this.box(event));
    } else if (this.pressedPart !== null) {
      if (!this.dragging) {
        this.dragging = drag.begin('mouse', this.pressedPart, this.grabPoint, this.startX / viewport.width, this.startY / viewport.height, 1);
        if (!this.dragging) this.pressedPart = null;
      }
      // In depth mode, dragging up pushes the part away.
      drag.move('mouse', x, y, Math.exp(((this.startY - event.offsetY) / viewport.height) * 1.5));
      this.deps.dragging(this.dragging, x, y);
    }
  };

  private up = (event: PointerEvent): void => {
    if (this.action === 'none' || event.button > 0) return;
    const { viewport, store, drag, wires, picker, tool } = this.deps;
    const { action } = this;
    const x = this.u(event);
    const y = this.v(event);
    this.action = 'none';
    viewport.controls.enabled = true;
    if (action === 'tool') return tool()?.up(x, y);
    if (action === 'box') {
      this.deps.showBox(null);
      if (this.dragging) this.deps.selectBox(this.box(event), true);
    } else if (this.dragging && action === 'part') {
      this.deps.dragging(false, x, y);
      if (this.deps.dropped(x, y)) drag.cancel();
      else drag.end('mouse');
    } else if (!this.dragging) {
      // Only wires can be hit when no part is.
      const wire = this.pressedPart === null ? picker.pickWire(x, y, 6) : null;
      wires.select(wire);
      if (this.pressedPart) store.select([this.pressedPart], event.shiftKey || event.ctrlKey ? 'toggle' : 'set');
      else if (!event.shiftKey) store.select([]);
    }
    this.dragging = false;
    this.pressedPart = null;
  };

  private cancel = (): void => {
    if (this.action === 'tool') this.deps.tool()?.cancel();
    if (this.action === 'part') this.deps.drag.cancel();
    this.deps.showBox(null);
    this.deps.dragging(false, 0, 0);
    this.action = 'none';
    this.dragging = false;
    this.pressedPart = null;
    this.deps.viewport.controls.enabled = true;
  };

  private box(event: PointerEvent): ScreenBox {
    const { width, height } = this.deps.viewport;
    return { x0: Math.min(this.startX, event.offsetX) / width, y0: Math.min(this.startY, event.offsetY) / height, x1: Math.max(this.startX, event.offsetX) / width, y1: Math.max(this.startY, event.offsetY) / height };
  }

  private u(event: MouseEvent): number {
    return event.offsetX / this.deps.viewport.width;
  }

  private v(event: MouseEvent): number {
    return event.offsetY / this.deps.viewport.height;
  }
}
