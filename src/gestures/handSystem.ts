import { CAMERA, DEFAULT_HAND_SETTINGS, type HandSettings } from '../config';
import type { FrameLoop } from '../scene/frameLoop';
import { loadHandSettings, saveHandSettings } from '../storage/handSettings';
import type { Say } from '../studio/studio';
import { closeCamera, openCamera } from '../tracking/camera';
import { HandDetector } from '../tracking/detector';
import { HandPipeline, type RawFrame } from '../tracking/handPipeline';
import { CalibrationPanel } from '../ui/calibrationPanel';
import { CameraPreview } from '../ui/cameraPreview';
import { DebugPanel } from '../ui/debugPanel';
import { HandOverlay } from '../ui/handOverlay';
import { HandController, type HandDeps } from './handController';

export type CameraState = 'off' | 'starting' | 'on';

export interface HandSystemParts extends Omit<HandDeps, 'pipeline' | 'refused'> {
  loop: FrameLoop;
  say: Say;
  skeleton(): boolean;
  cameraChanged(state: CameraState): void;
}

/** Everything to do with hands: camera, tracking, gestures, calibration and their panels. */
export class HandSystem {
  readonly pipeline: HandPipeline;
  readonly controller: HandController;
  readonly debug: DebugPanel;
  readonly elements: readonly HTMLElement[];
  private readonly detector: HandDetector;
  private readonly overlay: HandOverlay;
  private readonly preview: CameraPreview;
  private readonly calibration: CalibrationPanel;
  private calibrated: boolean;
  private on = false;
  private starting = false;
  private warnedLowLight = false;
  private ticker = 0;

  constructor(private readonly deps: HandSystemParts) {
    const { viewport, loop, say } = deps;
    const saved = loadHandSettings();
    this.calibrated = saved.calibrated;
    this.pipeline = new HandPipeline(saved.settings);
    this.controller = new HandController({ ...deps, pipeline: this.pipeline, refused: (message) => say(message, 'warn') });
    this.detector = new HandDetector(
      (frame) => this.ingest(frame),
      (message) => {
        this.stop();
        say(message, 'warn');
      },
    );
    this.overlay = new HandOverlay(this.controller, this.pipeline, deps.skeleton);
    this.preview = new CameraPreview(this.pipeline, () => this.toggleCamera(), () => this.calibrate());
    this.calibration = new CalibrationPanel(this.pipeline, (settings) => this.endCalibration(settings));
    this.debug = new DebugPanel(loop, this.detector, this.pipeline, this.controller, viewport, (ok) =>
      say(ok ? 'Numbers copied. Paste them in your message.' : 'Copy was blocked. Select the text instead.', ok ? 'info' : 'warn'),
    );
    this.elements = [this.debug.root, this.calibration.root, this.overlay.canvas];
    loop.add((_now, dt) => {
      const moving = this.controller.frame(dt);
      this.overlay.draw(viewport.width, viewport.height);
      return moving;
    });
  }

  get cameraView(): HTMLElement {
    return this.preview.root;
  }

  get running(): boolean {
    return this.on;
  }

  private setState(state: CameraState): void {
    this.preview.setState(state);
    this.deps.cameraChanged(state);
  }

  get calibrating(): boolean {
    return this.calibration.active;
  }

  toggleCamera(): void {
    if (this.on) this.stop();
    else void this.start();
  }

  calibrate(): void {
    if (!this.on) return this.deps.say('Start the camera first, then calibrate.', 'warn');
    this.controller.paused = true;
    this.calibration.begin();
  }

  cancelCalibration(): void {
    this.calibration.cancel();
  }

  /** Accepts one detector result. Tests call this with simulated hands. */
  ingest(frame: RawFrame): void {
    this.pipeline.ingest(frame);
    this.afterTracking(frame.time);
  }

  private async start(): Promise<void> {
    if (this.starting) return;
    this.starting = true;
    const { say } = this.deps;
    this.setState('starting');
    say('Allow the camera if your browser asks. Loading the hand model…', 'warn');
    try {
      const stream = await openCamera(this.preview.video);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        this.stop();
        say('The camera was disconnected.', 'warn');
      });
      await this.detector.load();
      this.on = true;
      this.warnedLowLight = false;
      this.detector.start(this.preview.video);
      this.ticker = window.setInterval(this.tick, 50);
      this.setState('on');
      say(this.calibrated ? 'Camera on. Show your hand.' : 'Camera on.');
      if (!this.calibrated) this.calibrate();
    } catch (error) {
      console.warn('Hand tracking did not start', error);
      this.stop();
      say(error instanceof Error ? error.message : String(error), 'warn');
    } finally {
      this.starting = false;
    }
  }

  private stop(): void {
    this.on = false;
    window.clearInterval(this.ticker);
    this.detector.stop();
    closeCamera(this.preview.video);
    this.calibration.cancel();
    this.pipeline.reset();
    this.controller.releaseAll();
    this.setState('off');
    this.deps.loop.request();
  }

  /** Notices lost hands even if the camera stops sending pictures. */
  private tick = (): void => {
    const now = performance.now();
    // Only a lost hand matters here: gesture timing must rest on real camera frames.
    if (this.pipeline.tick(now)) this.afterTracking(now);
    const rate = this.detector.cameraRate;
    if (!this.warnedLowLight && rate.samples === 32 && rate.rate(now) > 0 && rate.rate(now) < CAMERA.lowFps) {
      this.warnedLowLight = true;
      this.deps.say(
        `Your camera is only sending ${rate.rate(now).toFixed(0)} pictures per second. More light in the room usually fixes this.`, 'warn',
      );
    }
  };

  private afterTracking(now: number): void {
    this.controller.update(now);
    this.calibration.update(now);
    this.preview.draw();
    this.deps.loop.request();
  }

  private endCalibration(settings: HandSettings | null): void {
    this.controller.paused = false;
    const { say } = this.deps;
    if (settings) {
      this.pipeline.settings = settings;
      this.calibrated = true;
      const saved = saveHandSettings(settings);
      say(saved ? 'Calibration saved. Point at a part, then pinch and hold.' : 'Calibrated, but this browser would not save it.', saved ? 'info' : 'warn');
    } else if (this.pipeline.settings === DEFAULT_HAND_SETTINGS && this.on) {
      say('Using standard hand settings. Press C to calibrate.');
    }
  }
}
