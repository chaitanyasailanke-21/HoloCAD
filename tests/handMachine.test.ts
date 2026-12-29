import { describe, expect, it } from 'vitest';
import { DEFAULT_HAND_SETTINGS, GESTURE } from '../src/config';
import { ABSENT, stepHand, type HandEvent, type HandInput, type HandState } from '../src/gestures/handMachine';
import { HandPipeline } from '../src/tracking/handPipeline';
import { seededRandom, simulateFrame } from './support/simulatedHand';

const FRAME = 1000 / 30;
const pinch = DEFAULT_HAND_SETTINGS.pinch;

/** Feeds inputs through the machine and records what happens. */
class Rig {
  state: HandState = ABSENT;
  now = 0;
  readonly log: string[] = [];
  private readonly events: HandEvent[] = [];

  step(change: Partial<HandInput>, times = 1): this {
    for (let i = 0; i < times; i++) {
      const input: HandInput = {
        status: 'tracked', pinch: 1, x: 0.5, y: 0.5, target: 'cube', grabbable: true, now: this.now, ...change,
      };
      this.events.length = 0;
      this.state = stepHand(this.state, input, pinch, this.events);
      for (const event of this.events) this.log.push(event.type === 'grabEnd' ? `grabEnd:${event.reason}` : event.type);
      this.now += FRAME;
    }
    return this;
  }
}

describe('stepHand', () => {
  it('turns a quick pinch into one click', () => {
    const rig = new Rig().step({}, 3).step({ pinch: 0.1 }, 3).step({}, 4);
    expect(rig.log).toEqual(['press', 'pressEnd', 'click']);
  });

  it('turns a held pinch into one grab and one release', () => {
    const rig = new Rig().step({}, 3).step({ pinch: 0.1 }, 20).step({}, 4);
    expect(rig.log).toEqual(['press', 'pressEnd', 'grabStart', 'grabEnd:released']);
    expect(rig.state.kind).toBe('pointing');
  });

  it('grabs early when the pinched hand moves', () => {
    const rig = new Rig().step({}, 2).step({ pinch: 0.1 }, 2).step({ pinch: 0.1, x: 0.5 + GESTURE.grabSlop * 2 });
    expect(rig.state.kind).toBe('grabbing');
  });

  it('ignores a one-frame flicker in either direction', () => {
    const rig = new Rig().step({}, 3).step({ pinch: 0.1 }).step({}, 3);
    expect(rig.log).toEqual([]);
    rig.step({ pinch: 0.1 }, 12).step({ pinch: 0.9 }).step({ pinch: 0.1 }, 5);
    expect(rig.log).toEqual(['press', 'pressEnd', 'grabStart']);
  });

  it('does not flicker between the two thresholds', () => {
    const rig = new Rig().step({}, 3).step({ pinch: 0.1 }, 12);
    for (let i = 0; i < 40; i++) rig.step({ pinch: i % 2 ? pinch.start - 0.03 : pinch.release - 0.02 });
    expect(rig.log).toEqual(['press', 'pressEnd', 'grabStart']);
  });

  it('keeps hold through a short dropout and releases safely after a long one', () => {
    const rig = new Rig().step({}, 3).step({ pinch: 0.1 }, 12);
    rig.step({ status: 'held', pinch: 0.9 }, 5);
    expect(rig.state.kind).toBe('grabbing');
    rig.step({ status: 'absent' });
    expect(rig.log.at(-1)).toBe('grabEnd:lost');
  });

  it('never clicks because tracking was lost', () => {
    const rig = new Rig().step({}, 3).step({ pinch: 0.1 }, 3).step({ status: 'absent' });
    expect(rig.log).toEqual(['press', 'pressEnd']);
  });

  it('does not grab with a hand that reappears already pinched', () => {
    const rig = new Rig().step({ pinch: 0.1 }, 20);
    expect(rig.log).toEqual([]);
    expect(rig.state.kind).toBe('waitOpen');
    rig.step({}, 1).step({ pinch: 0.1 }, 12);
    expect(rig.state.kind).toBe('grabbing');
  });

  it('presses buttons but never drags them, and never grabs empty space', () => {
    const onButton = new Rig().step({ grabbable: false }, 2).step({ pinch: 0.1, grabbable: false }, 30).step({ grabbable: false }, 4);
    expect(onButton.log).toEqual(['press', 'pressEnd', 'click']);
    const empty = new Rig().step({ target: null, grabbable: false }, 2).step({ pinch: 0.1, target: null, grabbable: false }, 30);
    expect(empty.state.kind).toBe('pinched');
  });

  it('returns the same state object when nothing changes', () => {
    const rig = new Rig().step({}, 2);
    const before = rig.state;
    expect(rig.step({}).state).toBe(before);
  });
});

describe('simulated camera through the whole chain', () => {
  function run(openAt: (ms: number) => number, durationMs: number, noise = 0, fps = 30): string[] {
    const pipeline = new HandPipeline(DEFAULT_HAND_SETTINGS);
    const random = seededRandom(3);
    const log: string[] = [];
    let state: HandState = ABSENT;
    for (let now = 0; now < durationMs; now += 1000 / fps) {
      pipeline.ingest(simulateFrame(now, [{ side: 'right', x: 0.6, y: 0.8, open: openAt(now), noise }], random));
      const hand = pipeline.right;
      const events: HandEvent[] = [];
      state = stepHand(state, { status: hand.status, pinch: hand.pinch, x: hand.x, y: hand.y, target: 'cube', grabbable: true, now }, pinch, events);
      log.push(...events.map((event) => event.type));
    }
    return log;
  }

  it.each([25, 30, 60])('catches a fast 130 ms pinch at %i pictures per second', (fps) => {
    // 60 ms closing, 130 ms closed, 60 ms opening.
    const open = (t: number): number => {
      if (t < 500 || t > 750) return 1;
      if (t < 560) return 1 - (t - 500) / 60;
      return t < 690 ? 0 : (t - 690) / 60;
    };
    const log = run(open, 1500, 0.002, fps);
    expect(log.filter((type) => type === 'press')).toHaveLength(1);
    expect(log.filter((type) => type === 'click' || type === 'grabEnd')).toHaveLength(1);
  });

  it('holds one steady grab for five noisy seconds', () => {
    const log = run((t) => (t < 500 || t > 5500 ? 1 : 0.05), 6000, 0.004);
    expect(log).toEqual(['press', 'pressEnd', 'grabStart', 'grabEnd']);
  });

  it('does nothing while an open hand rests, even with noise', () => {
    expect(run(() => 0.8, 5000, 0.004)).toEqual([]);
  });
});
