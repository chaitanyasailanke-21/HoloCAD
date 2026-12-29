import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { createLandmarker, packResult, type Delegate } from './landmarker';
import type { RawFrame } from './handPipeline';
import { blockOutsideNetwork } from './networkGuard';

export interface WorkerRequest {
  bitmap: ImageBitmap;
  time: number;
}

export type WorkerReply =
  | { type: 'ready'; delegate: Delegate }
  | { type: 'failed'; message: string }
  | { type: 'result'; frame: RawFrame; detectMs: number };

blockOutsideNetwork();

const reply = (message: WorkerReply): void => self.postMessage(message);
let landmarker: HandLandmarker | null = null;
let lastTime = 1;

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { bitmap, time } = event.data;
  try {
    if (!landmarker) throw new Error('The hand model is not loaded yet');
    const start = performance.now();
    lastTime = Math.max(lastTime + 1, time); // MediaPipe needs strictly rising times.
    const result = landmarker.detectForVideo(bitmap, lastTime);
    reply({
      type: 'result',
      frame: packResult(result, time, bitmap.width / bitmap.height),
      detectMs: performance.now() - start,
    });
  } catch (error) {
    reply({ type: 'failed', message: String(error) });
  } finally {
    bitmap.close();
  }
};

createLandmarker(true).then(
  (created) => {
    landmarker = created.landmarker;
    reply({ type: 'ready', delegate: created.delegate });
  },
  (error: unknown) => reply({ type: 'failed', message: String(error) }),
);
