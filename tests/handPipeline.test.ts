import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_HAND_SETTINGS } from '../src/config';
import { HandPipeline } from '../src/tracking/handPipeline';
import { seededRandom, simulateFrame, type SimulatedHand } from './support/simulatedHand';

const FRAME = 1000 / 30;
const right = (extra: Partial<SimulatedHand> = {}): SimulatedHand => ({ side: 'right', x: 0.6, y: 0.8, open: 1, ...extra });
const left = (extra: Partial<SimulatedHand> = {}): SimulatedHand => ({ side: 'left', x: 0.3, y: 0.8, open: 1, ...extra });

let pipeline: HandPipeline;
beforeEach(() => {
  pipeline = new HandPipeline(DEFAULT_HAND_SETTINGS);
});

describe('mirroring and mapping', () => {
  it('moves right on screen when the right hand moves right', () => {
    pipeline.ingest(simulateFrame(0, [right({ x: 0.5 })]));
    const before = pipeline.right.x;
    for (let i = 1; i < 15; i++) pipeline.ingest(simulateFrame(i * FRAME, [right({ x: 0.6 })]));
    expect(pipeline.right.x).toBeGreaterThan(before + 0.1);
  });

  it('keeps the cursor on screen beyond the comfortable area', () => {
    pipeline.ingest(simulateFrame(0, [right({ x: 1.1, y: 0.2 })]));
    expect(pipeline.right.x).toBe(1);
    expect(pipeline.right.y).toBe(0);
  });
});

describe('pinch value', () => {
  it('is the same near and far from the camera', () => {
    const values = [0.12, 0.25, 0.4].map((size) => {
      const p = new HandPipeline(DEFAULT_HAND_SETTINGS);
      p.ingest(simulateFrame(0, [right({ open: 0.5, size })]));
      return p.right.pinch;
    });
    expect(values[1]).toBeCloseTo(values[0], 3);
    expect(values[2]).toBeCloseTo(values[0], 3);
  });

  it('is clearly different open and closed', () => {
    pipeline.ingest(simulateFrame(0, [right({ open: 1 }), left({ open: 0 })]));
    expect(pipeline.right.pinch).toBeGreaterThan(0.75);
    expect(pipeline.left.pinch).toBeLessThan(0.05);
  });

  it('does not mistake fingertips that only line up in the picture for a pinch', () => {
    const frame = simulateFrame(0, [right({ open: 0 })]);
    const open = simulateFrame(0, [right({ open: 1 })]);
    frame.world.set(open.world);
    pipeline.ingest(frame);
    expect(pipeline.right.pinch).toBeGreaterThan(DEFAULT_HAND_SETTINGS.pinch.start);
  });
});

describe('cursor steadiness', () => {
  // A 56 px button on an 860 px window leaves 0.032 of the height on either side of its middle.
  it.each([4, 6, 10, 14])('stays within a small button while a pinch closes over %i frames', (frames) => {
    const random = seededRandom(5);
    let t = 0;
    const show = (open: number) => pipeline.ingest(simulateFrame((t += FRAME), [right({ y: 0.75, open, noise: 0.001 })], random));
    for (let i = 0; i < 30; i++) show(1);
    const { x, y } = pipeline.right;
    for (let i = 1; i <= frames; i++) show(1 - i / frames);
    expect(Math.abs(pipeline.right.y - y)).toBeLessThan(0.03);
    expect(Math.abs(pipeline.right.x - x)).toBeLessThan(0.02);
  });
  it('shakes far less than the raw data when the hand is still', () => {
    const random = seededRandom(7);
    let rawSum = 0;
    let smoothSum = 0;
    let previousRaw = 0;
    let previousSmooth = 0;
    for (let i = 0; i < 120; i++) {
      const frame = simulateFrame(i * FRAME, [right({ noise: 0.003 })], random);
      const raw = 1 - frame.landmarks[8 * 3];
      pipeline.ingest(frame);
      if (i > 30) {
        rawSum += Math.abs(raw - previousRaw);
        smoothSum += Math.abs(pipeline.right.camX - previousSmooth);
      }
      previousRaw = raw;
      previousSmooth = pipeline.right.camX;
    }
    expect(smoothSum).toBeLessThan(rawSum * 0.35);
  });

  it('keeps up with a fast hand', () => {
    let x = 0.3;
    for (let i = 0; i < 12; i++) {
      x = 0.3 + i * 0.035; // About one picture width per second.
      pipeline.ingest(simulateFrame(i * FRAME, [right({ x })]));
    }
    const target = x + (-0.35 * 0.25) / (4 / 3);
    expect(target - pipeline.right.camX).toBeLessThan(0.035);
  });

  it('barely moves while the fingers close', () => {
    let t = 0;
    for (; t < 10; t++) pipeline.ingest(simulateFrame(t * FRAME, [right()]));
    const { x, y } = pipeline.right;
    for (let i = 1; i <= 6; i++, t++) pipeline.ingest(simulateFrame(t * FRAME, [right({ open: 1 - i / 6 })]));
    // Without the knuckle hand-over the fingertip alone would travel over 0.28 of the screen height.
    expect(Math.hypot(pipeline.right.x - x, pipeline.right.y - y)).toBeLessThan(0.09);
    const held = { x: pipeline.right.x, y: pipeline.right.y };
    for (let i = 0; i < 10; i++, t++) pipeline.ingest(simulateFrame(t * FRAME, [right({ open: 0 })]));
    expect(Math.hypot(pipeline.right.x - held.x, pipeline.right.y - held.y)).toBeLessThan(0.01);
  });
});

describe('lost tracking', () => {
  it('holds position for under 200 ms, then lets go', () => {
    pipeline.ingest(simulateFrame(0, [right()]));
    const { x } = pipeline.right;
    pipeline.ingest(simulateFrame(50, []));
    expect(pipeline.right.status).toBe('held');
    pipeline.ingest(simulateFrame(190, []));
    expect(pipeline.right.status).toBe('held');
    expect(pipeline.right.x).toBe(x);
    pipeline.ingest(simulateFrame(210, []));
    expect(pipeline.right.status).toBe('absent');
  });

  it('continues with the same hand after a short gap', () => {
    pipeline.ingest(simulateFrame(0, [right()]));
    pipeline.ingest(simulateFrame(100, []));
    pipeline.ingest(simulateFrame(150, [right({ x: 0.63 })]));
    expect(pipeline.right.status).toBe('tracked');
    expect(pipeline.left.status).toBe('absent');
  });

  it('notices when the camera itself stops', () => {
    pipeline.ingest(simulateFrame(0, [right()]));
    expect(pipeline.tick(60)).toBe(false);
    expect(pipeline.right.status).toBe('tracked');
    pipeline.tick(150);
    expect(pipeline.right.status).toBe('held');
    pipeline.tick(260);
    expect(pipeline.right.status).toBe('absent');
  });
});

describe('identity', () => {
  it('keeps each hand while they cross, even with swapped order and wrong labels', () => {
    for (let i = 0; i <= 40; i++) {
      const at = i / 40;
      const l = left({ x: 0.2 + 0.6 * at, y: 0.78 });
      const r = right({ x: 0.8 - 0.6 * at, y: 0.86 });
      const confused = i >= 17 && i <= 23; // The labels flip while the hands overlap.
      if (confused) [l.side, r.side] = [r.side, l.side];
      pipeline.ingest(simulateFrame(i * FRAME, i % 3 === 0 ? [r, l] : [l, r]));
      expect(pipeline.left.status).toBe('tracked');
      expect(pipeline.right.status).toBe('tracked');
    }
    expect(pipeline.left.centerX).toBeGreaterThan(0.7);
    expect(pipeline.right.centerX).toBeLessThan(0.3);
  });

  it('keeps each hand when one is hidden behind the other for a moment', () => {
    for (let i = 0; i <= 40; i++) {
      const at = i / 40;
      const l = left({ x: 0.2 + 0.6 * at, y: 0.78 });
      const r = right({ x: 0.8 - 0.6 * at, y: 0.86 });
      pipeline.ingest(simulateFrame(i * FRAME, i >= 19 && i <= 22 ? [l] : [l, r]));
    }
    expect(pipeline.left.centerX).toBeGreaterThan(0.7);
    expect(pipeline.right.centerX).toBeLessThan(0.3);
  });

  it('ignores a second copy of the same hand', () => {
    pipeline.ingest(simulateFrame(0, [right({ score: 0.7 }), right({ x: 0.605, score: 0.9 })]));
    expect(pipeline.right.status).toBe('tracked');
    expect(pipeline.left.status).toBe('absent');
  });

  it('gives a second hand the free slot when both get the same label', () => {
    pipeline.ingest(simulateFrame(0, [right({ x: 0.7 }), right({ x: 0.2 })]));
    expect(pipeline.left.status).toBe('tracked');
    expect(pipeline.right.status).toBe('tracked');
  });
});
