import type { CameraState } from '../gestures/handSystem';
import type { HandPipeline } from '../tracking/handPipeline';
import { VALUES } from '../tracking/handMath';
import { button, el } from './dom';

const WIDTH = 288;
const HEIGHT = 216;

/** Mirrored camera picture with the active area, hand status and camera controls. */
export class CameraPreview {
  readonly video = el('video');
  readonly root = el('div', 'camera');
  private readonly figure = el('figure', 'preview');
  private readonly status = el('p', 'dim');
  private readonly canvas = el('canvas');
  private readonly ctx = this.canvas.getContext('2d');
  private readonly power: HTMLButtonElement;
  private readonly calibrate: HTMLButtonElement;
  private state: CameraState = 'off';

  constructor(private readonly pipeline: HandPipeline, toggle: () => void, calibrate: () => void) {
    this.video.muted = true;
    this.video.playsInline = true;
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.figure.append(this.video, this.canvas);
    this.figure.setAttribute('aria-label', 'Camera picture');
    this.power = button('', 'Turn hand tracking on or off (H)', toggle);
    this.power.classList.add('primary');
    this.calibrate = button('Calibrate', 'Teach the app your hand, about 20 seconds (C)', calibrate);
    this.root.append(this.figure, this.status, el('div', 'actions', '', this.power, this.calibrate));
    this.setState('off');
  }

  setState(state: CameraState): void {
    this.state = state;
    this.figure.hidden = state !== 'on';
    this.power.textContent = state === 'on' ? 'Stop camera' : state === 'starting' ? 'Starting…' : 'Start camera';
    this.power.disabled = state === 'starting';
    this.calibrate.disabled = state !== 'on';
    this.status.textContent = state === 'off'
      ? 'The camera is off. When you start it, your browser asks for permission. The picture is read on this computer, is never stored and is never sent anywhere.'
      : state === 'starting' ? 'Waiting for the camera and the hand model.' : 'Show your hand to the camera.';
  }

  draw(): void {
    const { ctx } = this;
    if (!ctx || this.state !== 'on') return;
    const text = this.pipeline.hands.map((hand) => `${hand.side === 'left' ? 'Left' : 'Right'}: ${hand.status === 'absent' ? 'not seen' : hand.status === 'held' ? 'lost, holding' : `${Math.round(hand.confidence * 100)}% sure`}`).join('   ');
    if (this.status.textContent !== text) this.status.textContent = text;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    const { left, right, top, bottom } = this.pipeline.settings.region;
    ctx.strokeStyle = 'rgba(63, 216, 255, 0.7)';
    ctx.strokeRect(left * WIDTH, top * HEIGHT, (right - left) * WIDTH, (bottom - top) * HEIGHT);
    ctx.fillStyle = '#3fd8ff';
    for (const hand of this.pipeline.hands) {
      if (hand.status === 'absent') continue;
      for (let i = 0; i < VALUES; i += 3) ctx.fillRect(hand.landmarks[i] * WIDTH - 1, hand.landmarks[i + 1] * HEIGHT - 1, 2, 2);
    }
  }
}
