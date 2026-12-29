import type { PinRef } from '../core/model';
import type { PinHit, WireLayer } from '../scene/wireLayer';
import type { Picker } from '../scene/picker';
import type { PointerTool } from './pointerTool';

/** Drag from pin to pin, or click one pin and then another. */
export class WireTool implements PointerTool {
  readonly hint = 'Drag from one pin to another. Click a wire to select it.';
  private from: PinHit | null = null;
  private pressed = false;
  private armed = false;

  constructor(
    private readonly wires: WireLayer,
    private readonly picker: Picker,
    private readonly connect: (from: PinRef, to: PinRef) => void,
  ) {}

  get source(): PinHit | null {
    return this.from;
  }

  hover(x: number, y: number, reachPx: number): void {
    this.wires.setHoveredPin(this.wires.pinAt(x, y, Math.max(reachPx, 14)));
    if (this.armed) this.draw(x, y);
  }

  down(x: number, y: number, reachPx: number): void {
    const pin = this.wires.pinAt(x, y, Math.max(reachPx, 14));
    this.pressed = true;
    if (this.armed && this.from) {
      if (pin && (pin.entity !== this.from.entity || pin.pin !== this.from.pin)) this.connect(this.from, pin);
      this.reset();
      return;
    }
    this.from = pin;
    this.wires.select(pin ? null : this.picker.pickWire(x, y, 8));
  }

  move(x: number, y: number): void {
    if (!this.pressed || !this.from) return;
    this.wires.setHoveredPin(this.wires.pinAt(x, y, 26));
    this.draw(x, y);
  }

  up(x: number, y: number): void {
    this.pressed = false;
    if (!this.from) return;
    const pin = this.wires.pinAt(x, y, 26);
    if (pin && (pin.entity !== this.from.entity || pin.pin !== this.from.pin)) {
      this.connect(this.from, pin);
      this.reset();
    } else if (pin) this.armed = true; // Released on the same pin: wait for a second click.
    else this.reset();
  }

  cancel(): boolean {
    const busy = this.from !== null;
    this.reset();
    return busy;
  }

  private draw(x: number, y: number): void {
    if (!this.from) return;
    const goal = this.wires.hoveredPin?.point ?? this.picker.ground(x, y, this.from.point.y);
    if (goal) this.wires.showDraft(this.from.point, goal);
  }

  private reset(): void {
    this.from = null;
    this.armed = false;
    this.pressed = false;
    this.wires.showDraft(null);
  }
}
