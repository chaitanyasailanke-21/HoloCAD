import { describe, expect, it } from 'vitest';
import { PALM } from '../src/config';
import { PalmWatcher, type PalmInput } from '../src/gestures/palms';
import { TwoHandGesture, type PairPose } from '../src/gestures/twoHand';

const pose = (gap: number, degrees = 0, cx = 500, cy = 400): PairPose => {
  const a = (degrees * Math.PI) / 180;
  return { ax: cx - (Math.cos(a) * gap) / 2, ay: cy - (Math.sin(a) * gap) / 2, bx: cx + (Math.cos(a) * gap) / 2, by: cy + (Math.sin(a) * gap) / 2 };
};

describe('two hands', () => {
  it('ignores small shakes', () => {
    const g = new TwoHandGesture(pose(300));
    expect(g.update(pose(310, 3))).toMatchObject({ mode: 'undecided', factor: 1, degrees: 0 });
  });
  it('spreading resizes without a jump and never turns', () => {
    const g = new TwoHandGesture(pose(300));
    let last = 1;
    for (let gap = 300; gap <= 600; gap += 5) {
      const { factor, degrees } = g.update(pose(gap, (gap - 300) / 40));
      expect(Math.abs(factor - last)).toBeLessThan(0.03);
      expect(degrees).toBe(0);
      last = factor;
    }
    expect(last).toBeGreaterThan(1.8);
  });
  it('turning keeps the size, past half a circle', () => {
    const g = new TwoHandGesture(pose(300));
    let result = g.change;
    for (let angle = 0; angle <= 270; angle += 4) result = g.update(pose(300 + angle / 10, angle));
    expect(result.factor).toBe(1);
    expect(result.degrees).toBeGreaterThan(245);
    expect(result.degrees).toBeLessThan(270);
  });
  it('reports the midpoint movement', () => {
    const g = new TwoHandGesture(pose(300));
    expect(g.update(pose(300, 0, 540, 370))).toMatchObject({ dx: 40, dy: -30, mode: 'undecided' });
  });
  it('stays finite when the hands touch', () => {
    const g = new TwoHandGesture(pose(300));
    const { factor } = g.update(pose(0));
    expect(Number.isFinite(factor)).toBe(true);
    expect(factor).toBeGreaterThan(0);
  });
});

const hand = (over: Partial<PalmInput> = {}): PalmInput => ({ seen: true, open: false, x: 0.5, y: 0.5, pinching: false, overUi: false, ...over });

describe('open palms', () => {
  it('opens the menu once after a still hold', () => {
    const w = new PalmWatcher();
    const menus = [];
    for (let t = 0; t < 2000; t += 33) menus.push(...w.update([hand({ open: true }), hand({ seen: false })], t).filter((e) => e.type === 'menu'));
    expect(menus).toHaveLength(1);
  });
  it('does not open while moving, or over a panel', () => {
    const w = new PalmWatcher();
    for (let t = 0; t < 2000; t += 33) {
      expect(w.update([hand({ open: true, x: 0.2 + t / 4000 }), hand({ seen: false })], t)).toEqual([]);
    }
    for (let t = 2000; t < 4000; t += 33) expect(w.update([hand({ open: true, overUi: true }), hand()], t)).toEqual([]);
  });
  it('two palms make a box that waits for the pinch', () => {
    const w = new PalmWatcher();
    const a = hand({ open: true, x: 0.2, y: 0.8 });
    const b = hand({ open: true, x: 0.7, y: 0.3 });
    let t = 0;
    for (; t <= PALM.boxHoldMs + 40; t += 33) w.update([a, b], t);
    expect(w.box).toEqual({ x0: 0.2, y0: 0.3, x1: 0.7, y1: 0.8 });
    w.update([a, hand({ x: 0.9, y: 0.1, pinching: true })], (t += 33));
    expect(w.box?.x1).toBe(0.7);
    for (let i = 0; i < 30; i++) w.update([hand(), hand()], (t += 33));
    expect(w.box).toBeNull();
  });
  it('drops the box when a hand disappears', () => {
    const w = new PalmWatcher();
    for (let t = 0; t < 600; t += 33) w.update([hand({ open: true }), hand({ open: true, x: 0.9 })], t);
    expect(w.update([hand({ open: true }), hand({ seen: false })], 640)).toEqual([{ type: 'boxEnd' }]);
  });
  it('does not open where a pinch just ended, but does after moving away', () => {
    const w = new PalmWatcher();
    const none = hand({ seen: false });
    const run = (from: number, x: number) => {
      const events = [];
      for (let t = from; t < from + 1500; t += 33) events.push(...w.update([hand({ open: true, x }), none], t));
      return events;
    };
    w.update([hand({ pinching: true }), none], 0);
    expect(run(33, 0.5)).toEqual([]);
    expect(run(2000, 0.7)).toHaveLength(1);
  });
});
