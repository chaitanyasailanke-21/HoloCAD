import { PALM } from '../config';

export interface PalmInput { seen: boolean; open: boolean; x: number; y: number; pinching: boolean; overUi: boolean }
export interface PalmBox { x0: number; y0: number; x1: number; y1: number }
export type PalmEvent = { readonly type: 'menu'; readonly x: number; readonly y: number } | { readonly type: 'box' } | { readonly type: 'boxEnd' };

interface Hold { since: number; x: number; y: number; fired: boolean }

/** Watches for open palms: one held still opens the menu, two span a selection box. */
export class PalmWatcher {
  /** The selection box between two open palms, while it is active. */
  box: PalmBox | null = null;
  private readonly holds: [Hold | null, Hold | null] = [null, null];
  private readonly lastPinch: ({ x: number; y: number } | null)[] = [null, null];
  private bothSince: number | null = null;
  private lastOpen = 0;

  update(hands: readonly [PalmInput, PalmInput], now: number): PalmEvent[] {
    const events: PalmEvent[] = [];
    const open = hands.map((hand) => hand.seen && hand.open && !hand.pinching);
    if (open[0] && open[1]) {
      this.holds[0] = this.holds[1] = null;
      this.bothSince ??= now;
      this.lastOpen = now;
      if (this.box || now - this.bothSince >= PALM.boxHoldMs) {
        if (!this.box) events.push({ type: 'box' });
        const [a, b] = hands;
        this.box = { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
      }
      return events;
    }
    this.bothSince = null;
    if (this.box) {
      // Closing a hand to pinch bends the fingers, so the box waits, frozen, for a moment.
      if (!hands[0].seen || !hands[1].seen || (now - this.lastOpen > PALM.boxGraceMs && !hands.some((hand) => hand.pinching))) {
        this.box = null;
        events.push({ type: 'boxEnd' });
      }
      return events;
    }
    hands.forEach((hand, i) => {
      const hold = this.holds[i];
      // An open hand right after letting go is resting, not asking for the menu.
      const last = this.lastPinch[i];
      if (hand.pinching) this.lastPinch[i] = { x: hand.x, y: hand.y };
      else if (last && (!hand.seen || Math.hypot(hand.x - last.x, hand.y - last.y) > PALM.leave)) this.lastPinch[i] = null;
      if (!open[i] || hand.overUi || this.lastPinch[i]) this.holds[i] = null;
      else if (!hold || Math.hypot(hand.x - hold.x, hand.y - hold.y) > PALM.still) this.holds[i] = { since: now, x: hand.x, y: hand.y, fired: hold?.fired ?? false };
      else if (!hold.fired && now - hold.since >= PALM.menuHoldMs) {
        hold.fired = true;
        events.push({ type: 'menu', x: hand.x, y: hand.y });
      }
    });
    return events;
  }

  /** How far a palm hold has come, 0 to 1, for the ring around the cursor. */
  progress(index: 0 | 1, now: number): number {
    const hold = this.holds[index];
    return !hold || hold.fired || now - hold.since < 150 ? 0 : Math.min(1, (now - hold.since) / PALM.menuHoldMs);
  }

  clear(): void {
    this.box = null;
    this.holds[0] = this.holds[1] = null;
    this.bothSince = null;
  }
}
