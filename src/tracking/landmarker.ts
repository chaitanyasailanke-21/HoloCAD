import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { DETECTOR } from '../config';
import { VALUES } from './handMath';
import type { RawFrame } from './handPipeline';

export type Delegate = 'GPU' | 'CPU';

/** Loads the hand model from this app's own files. Tries the graphics card first. */
export async function createLandmarker(inWorker: boolean): Promise<{ landmarker: HandLandmarker; delegate: Delegate }> {
  const base = new URL('/', self.location.origin).href;
  const files = await FilesetResolver.forVisionTasks(`${base}mediapipe/wasm`, inWorker);
  let failure: unknown;
  for (const delegate of ['GPU', 'CPU'] as const) {
    let landmarker: HandLandmarker | null = null;
    try {
      landmarker = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${base}models/hand_landmarker.task`, delegate },
        runningMode: 'VIDEO',
        numHands: DETECTOR.numHands,
        minHandDetectionConfidence: DETECTOR.minHandDetectionConfidence,
        minHandPresenceConfidence: DETECTOR.minHandPresenceConfidence,
        minTrackingConfidence: DETECTOR.minTrackingConfidence,
      });
      // The first run is slow and can expose a broken graphics driver, so do it now.
      landmarker.detectForVideo(new ImageData(64, 64), 1);
      return { landmarker, delegate };
    } catch (error) {
      failure = error;
      landmarker?.close();
    }
  }
  throw failure;
}

/** Copies a result into flat arrays that are cheap to send between threads. */
export function packResult(result: HandLandmarkerResult, time: number, aspect: number): RawFrame {
  const count = Math.min(result.landmarks.length, DETECTOR.numHands);
  const frame: RawFrame = {
    time, aspect, count,
    landmarks: new Float32Array(DETECTOR.numHands * VALUES),
    world: new Float32Array(DETECTOR.numHands * VALUES),
    sides: [], scores: [],
  };
  for (let hand = 0; hand < count; hand++) {
    for (let i = 0; i < VALUES / 3; i++) {
      const at = hand * VALUES + i * 3;
      const point = result.landmarks[hand][i];
      const world = result.worldLandmarks[hand][i];
      frame.landmarks[at] = point.x;
      frame.landmarks[at + 1] = point.y;
      frame.landmarks[at + 2] = point.z;
      frame.world[at] = world.x;
      frame.world[at + 1] = world.y;
      frame.world[at + 2] = world.z;
    }
    const label = result.handedness[hand][0];
    frame.sides.push(label.categoryName === 'Left' ? 'left' : 'right');
    frame.scores.push(label.score);
  }
  return frame;
}
