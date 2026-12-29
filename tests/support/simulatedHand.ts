import type { Side } from '../../src/tracking/identity';
import type { RawFrame } from '../../src/tracking/handPipeline';
import { VALUES } from '../../src/tracking/handMath';

/** An upright right hand in palm units: wrist at the origin, y pointing down, palm length 1. */
const SHAPE: readonly (readonly [number, number])[] = [
  [0, 0], [-0.3, -0.2], [-0.52, -0.42], [-0.68, -0.62], [-0.82, -0.8],
  [-0.28, -0.95], [-0.32, -1.35], [-0.34, -1.6], [-0.35, -1.82],
  [0, -1], [0, -1.45], [0, -1.72], [0, -1.95],
  [0.22, -0.93], [0.25, -1.3], [0.26, -1.55], [0.27, -1.75],
  [0.42, -0.8], [0.48, -1.05], [0.51, -1.22], [0.53, -1.38],
];

export interface SimulatedHand {
  side: Side;
  /** Wrist position as you see it on screen (mirrored picture), 0 to 1. */
  x: number;
  y: number;
  /** 1 = open, 0 = fingertips touching. */
  open: number;
  /** Palm length as a share of picture height; bigger means closer to the camera. */
  size?: number;
  /** Random error added to every point, in picture units. */
  noise?: number;
  score?: number;
}

/** Repeatable random numbers, so a failing test fails the same way every time. */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296 - 0.5;
  };
}

/** Builds what the detector would report for these hands, unmirrored like the real one. */
export function simulateFrame(time: number, hands: SimulatedHand[], random = seededRandom(1)): RawFrame {
  const aspect = 4 / 3;
  const frame: RawFrame = {
    time, aspect, count: hands.length,
    landmarks: new Float32Array(2 * VALUES), world: new Float32Array(2 * VALUES),
    sides: hands.map((hand) => hand.side), scores: hands.map((hand) => hand.score ?? 0.95),
  };
  hands.forEach((hand, h) => {
    const { size = 0.25, noise = 0 } = hand;
    const flip = hand.side === 'left' ? -1 : 1;
    const meet = [-0.5, -1.25] as const;
    SHAPE.forEach(([shapeX, shapeY], i) => {
      let px = shapeX;
      let py = shapeY;
      // Closing brings the thumb and index fingers toward a meeting point.
      const bend = i === 4 || i === 8 ? 1 : i === 3 || i === 7 ? 0.6 : i === 6 ? 0.2 : 0;
      px += (meet[0] - px) * bend * (1 - hand.open);
      py += (meet[1] - py) * bend * (1 - hand.open);
      const at = h * VALUES + i * 3;
      const screenX = hand.x + (px * flip * size) / aspect + random() * 2 * noise;
      frame.landmarks[at] = 1 - screenX;
      frame.landmarks[at + 1] = hand.y + py * size + random() * 2 * noise;
      frame.world[at] = -px * flip * 0.09;
      frame.world[at + 1] = py * 0.09;
    });
  });
  return frame;
}
