import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { DETECTOR } from '../config';
import type { WorkerReply, WorkerRequest } from './detector.worker';
import type { RawFrame } from './handPipeline';
import { RateMeter } from './rateMeter';

/** Finds hands in the newest video frame. Frames that arrive while it is busy are skipped, never queued. */
export class HandDetector {
  readonly trackingRate = new RateMeter();
  readonly cameraRate = new RateMeter();
  detectMs = 0;
  /** From picking up a frame to having its hands, in ms. */
  latencyMs = 0;
  backend = 'not loaded';

  private worker: Worker | null = null;
  private local: HandLandmarker | null = null;
  private localPack: typeof import('./landmarker').packResult | null = null;
  private video: HTMLVideoElement | null = null;
  private busy = false;
  private fresh = false;
  private lastTime = 1;
  /** Ignores replies that belong to an earlier start. */
  private run = 0;

  constructor(
    private readonly onFrame: (frame: RawFrame) => void,
    private readonly onError: (message: string) => void,
  ) {}

  /** Loads the model once; later calls return at once. */
  async load(): Promise<void> {
    if (this.worker || this.local) return;
    try {
      await this.loadWorker();
    } catch (error) {
      console.warn('Hand tracking worker unavailable, using the main thread', error);
      await this.loadLocal();
    }
  }

  start(video: HTMLVideoElement): void {
    this.video = video;
    this.run++;
    this.busy = this.fresh = false;
    this.trackingRate.reset();
    this.cameraRate.reset();
    this.watch(video, this.run);
  }

  stop(): void {
    this.video = null;
    this.run++;
  }

  private watch(video: HTMLVideoElement, run: number): void {
    video.requestVideoFrameCallback((now) => {
      if (run !== this.run) return;
      this.cameraRate.mark(now);
      this.fresh = true;
      this.pump();
      this.watch(video, run);
    });
  }

  private pump(): void {
    if (this.busy || !this.fresh || !this.video) return;
    this.fresh = false;
    this.busy = true;
    if (this.worker) void this.sendToWorker(this.worker, this.video, this.run);
    else this.detectLocally(this.video, this.run);
  }

  private async sendToWorker(worker: Worker, video: HTMLVideoElement, run: number): Promise<void> {
    const time = performance.now();
    try {
      const bitmap = await createImageBitmap(video);
      if (run !== this.run) return bitmap.close();
      worker.postMessage({ bitmap, time } satisfies WorkerRequest, [bitmap]);
    } catch (error) {
      // One unreadable video frame is harmless; the next one gets its turn.
      console.warn('Skipped a video frame', error);
      if (run === this.run) this.busy = false;
    }
  }

  private deliver(frame: RawFrame, detectMs: number): void {
    const now = performance.now();
    this.detectMs += 0.1 * (detectMs - this.detectMs);
    this.latencyMs += 0.1 * (now - frame.time - this.latencyMs);
    this.trackingRate.mark(now);
    this.onFrame(frame);
  }

  private next(): void {
    this.busy = false;
    this.pump();
  }

  private loadWorker(): Promise<void> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./detector.worker.ts', import.meta.url), { type: 'module' });
      const fail = (reason: string): void => {
        window.clearTimeout(timeout);
        worker.terminate();
        reject(new Error(reason));
      };
      const timeout = window.setTimeout(() => fail('The hand model took too long to load'), DETECTOR.initTimeoutMs);
      worker.onerror = (event) => fail(event.message || 'The worker could not start');
      worker.onmessage = (event: MessageEvent<WorkerReply>) => {
        const message = event.data;
        if (message.type === 'failed') return fail(message.message);
        if (message.type !== 'ready') return;
        window.clearTimeout(timeout);
        this.worker = worker;
        this.backend = `worker, ${message.delegate}`;
        worker.onmessage = this.onWorkerReply;
        worker.onerror = (error) => this.crash(error.message);
        resolve();
      };
    });
  }

  private onWorkerReply = (event: MessageEvent<WorkerReply>): void => {
    if (event.data.type === 'result') {
      if (this.video) this.deliver(event.data.frame, event.data.detectMs);
      this.next();
    } else if (event.data.type === 'failed') {
      this.crash(event.data.message);
    }
  };

  private crash(message: string): void {
    this.worker?.terminate();
    this.worker = null;
    this.stop();
    this.onError(`Hand tracking stopped (${message}). Press Start camera to restart it.`);
  }

  private async loadLocal(): Promise<void> {
    const [{ createLandmarker, packResult }, { blockOutsideNetwork }] = await Promise.all([
      import('./landmarker'), import('./networkGuard'),
    ]);
    blockOutsideNetwork();
    const { landmarker, delegate } = await createLandmarker(false);
    this.local = landmarker;
    this.localPack = packResult;
    this.backend = `main thread, ${delegate}`;
  }

  private detectLocally(video: HTMLVideoElement, run: number): void {
    const { local, localPack } = this;
    if (!local || !localPack) return;
    const time = performance.now();
    this.lastTime = Math.max(this.lastTime + 1, time);
    const frame = localPack(local.detectForVideo(video, this.lastTime), time, video.videoWidth / video.videoHeight);
    const detectMs = performance.now() - time;
    this.deliver(frame, detectMs);
    // Stay "busy" for a moment so drawing gets its share of the main thread.
    window.setTimeout(() => {
      if (run === this.run) this.next();
    }, Math.max(4, DETECTOR.fallbackIntervalMs - detectMs));
  }
}
