import type { HandController } from '../gestures/handController';
import type { FrameLoop } from '../scene/frameLoop';
import type { HandDetector } from '../tracking/detector';
import type { HandPipeline } from '../tracking/handPipeline';
import type { Viewport } from '../scene/viewport';
import { button, el } from './dom';

/** Live numbers for tuning. Press D. */
export class DebugPanel {
  readonly root = el('aside', 'debug');
  private readonly text = el('pre');
  private timer = 0;

  constructor(
    private readonly loop: FrameLoop,
    private readonly detector: HandDetector,
    private readonly pipeline: HandPipeline,
    private readonly controller: HandController,
    private readonly viewport: Viewport,
    onCopied: (ok: boolean) => void,
  ) {
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Debug numbers');
    const copy = button('Copy numbers', 'Copy these numbers so you can paste them in a message', () => {
      navigator.clipboard.writeText(this.text.textContent ?? '').then(() => onCopied(true), () => onCopied(false));
    });
    this.root.append(this.text, copy);
  }

  countParts: () => number = () => 0;

  toggle(): void {
    this.root.hidden = !this.root.hidden;
    window.clearInterval(this.timer);
    if (this.root.hidden) return;
    this.refresh();
    this.timer = window.setInterval(() => this.refresh(), 200);
  }

  private refresh(): void {
    const now = performance.now();
    const { detector, pipeline } = this;
    const { start, release } = pipeline.settings.pinch;
    const { info } = this.viewport.renderer;
    const parts = this.countParts();
    // Only Chrome and Edge report page memory.
    const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
    const renderFps = this.loop.fps(now);
    const lines = [
      `Render      ${renderFps ? `${renderFps.toFixed(0)} fps` : 'idle (nothing moving)'}`,
      `Tracking    ${detector.trackingRate.rate(now).toFixed(0)} fps`,
      `Camera      ${detector.cameraRate.rate(now).toFixed(0)} fps`,
      `Detection   ${detector.detectMs.toFixed(0)} ms  (total delay ${detector.latencyMs.toFixed(0)} ms)`,
      `Engine      ${detector.backend}`,
      `Drawing     ${info.render.calls} draw calls, ${Math.round(info.render.triangles / 1000)}k triangles, ${parts} parts`,
      `Graphics    ${info.memory.geometries} shapes, ${info.memory.textures} textures${heap ? `, page memory ${Math.round(heap / 1048576)} MB` : ''}`,
      `Pinch at    below ${start.toFixed(2)}, release above ${release.toFixed(2)}`,
    ];
    for (const { hand, state } of this.controller.pointers) {
      const name = hand.side === 'left' ? 'Left ' : 'Right';
      lines.push(
        hand.status === 'absent'
          ? `${name}       not visible`
          : `${name}       pinch ${hand.pinch.toFixed(2)}  ${state.kind}  ${hand.openPalm ? 'palm  ' : ''}${hand.status}  sure ${Math.round(hand.confidence * 100)}%  x ${hand.x.toFixed(2)} y ${hand.y.toFixed(2)}`,
      );
    }
    this.text.textContent = lines.join('\n');
  }
}
