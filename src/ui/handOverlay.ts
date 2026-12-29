import type { HandController, HandPointer } from '../gestures/handController';
import type { HandPipeline } from '../tracking/handPipeline';
import { BONES, VALUES } from '../tracking/handMath';
import { el } from './dom';

const CYAN = '63, 216, 255';
const AMBER = '255, 182, 72';
const RING = 17;

/** Draws the hand skeletons, cursor rings and action labels above the 3D view. */
export class HandOverlay {
  readonly canvas = el('canvas', 'hand-overlay');
  private readonly ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private hadHands = false;

  constructor(
    private readonly controller: HandController,
    private readonly pipeline: HandPipeline,
    private readonly skeleton: () => boolean,
  ) {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D drawing is not available');
    this.ctx = ctx;
    this.canvas.setAttribute('aria-hidden', 'true');
  }

  draw(width: number, height: number): void {
    const hasHands = this.controller.anyHand;
    if (!hasHands && !this.hadHands) return;
    this.hadHands = hasHands;
    this.resize(width, height);
    this.ctx.clearRect(0, 0, width, height);
    for (const pointer of this.controller.pointers) if (pointer.hand.status !== 'absent') this.drawHand(pointer);
  }

  private drawHand(pointer: HandPointer): void {
    const { ctx, width, height } = this;
    const { hand } = pointer;
    const x = pointer.x * width;
    const y = pointer.y * height;
    const held = hand.status === 'held';
    const color = held ? AMBER : CYAN;
    const gripping = pointer.state.kind === 'grabbing' || pointer.state.kind === 'pinched';

    if (this.skeleton()) this.drawBones(pointer, x, y, color, held);

    // The ring fills as the pinch closes and turns solid once it counts.
    ctx.lineWidth = 2;
    ctx.strokeStyle = `rgba(${color}, 0.35)`;
    ctx.beginPath();
    ctx.arc(x, y, RING, 0, Math.PI * 2);
    ctx.stroke();
    const palm = this.controller.palms.progress(hand.side === 'left' ? 0 : 1, performance.now());
    if (palm > 0) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = `rgb(${AMBER})`;
      ctx.beginPath();
      ctx.arc(x, y, RING + 8, -Math.PI / 2, -Math.PI / 2 + palm * Math.PI * 2);
      ctx.stroke();
    }
    if (pointer.closeness > 0) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = `rgb(${color})`;
      ctx.beginPath();
      ctx.arc(x, y, RING, -Math.PI / 2, -Math.PI / 2 + pointer.closeness * Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = `rgb(${color})`;
    ctx.beginPath();
    ctx.arc(x, y, gripping ? 8 : 2.5, 0, Math.PI * 2);
    ctx.fill();

    if (!pointer.label) return;
    ctx.font = "14px 'Segoe UI', system-ui, sans-serif";
    ctx.textBaseline = 'middle';
    const textWidth = ctx.measureText(pointer.label).width;
    const textX = x + RING + 12 + textWidth > width ? x - RING - 12 - textWidth : x + RING + 12;
    ctx.fillStyle = 'rgba(5, 8, 11, 0.75)';
    ctx.fillRect(textX - 6, y - 12, textWidth + 12, 24);
    ctx.fillStyle = held ? `rgb(${AMBER})` : '#dcebf0';
    ctx.fillText(pointer.label, textX, y + 1);
  }

  /** The skeleton hangs from the cursor at natural proportions. */
  private drawBones(pointer: HandPointer, x: number, y: number, color: string, held: boolean): void {
    const { ctx, height } = this;
    const { hand } = pointer;
    const points = hand.landmarks;
    const scaleY = height * 0.8;
    const scaleX = scaleY * this.pipeline.aspect;
    ctx.beginPath();
    for (let i = 0; i < BONES.length; i += 2) {
      const a = BONES[i] * 3;
      const b = BONES[i + 1] * 3;
      ctx.moveTo(x + (points[a] - hand.camX) * scaleX, y + (points[a + 1] - hand.camY) * scaleY);
      ctx.lineTo(x + (points[b] - hand.camX) * scaleX, y + (points[b + 1] - hand.camY) * scaleY);
    }
    ctx.lineCap = 'round';
    // Two strokes give a glow far more cheaply than a canvas blur.
    ctx.strokeStyle = `rgba(${color}, 0.1)`;
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = `rgba(${color}, ${held ? 0.3 : 0.55})`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = `rgba(${color}, 0.8)`;
    for (let i = 0; i < VALUES; i += 3) {
      ctx.fillRect(
        x + (points[i] - hand.camX) * scaleX - 1.5, y + (points[i + 1] - hand.camY) * scaleY - 1.5, 3, 3,
      );
    }
  }

  private resize(width: number, height: number): void {
    if (this.width === width && this.height === height) return;
    this.width = width;
    this.height = height;
    const ratio = Math.min(window.devicePixelRatio, 2);
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
}
