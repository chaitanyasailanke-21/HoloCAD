import { CALIBRATION, type HandSettings } from '../config';

export const CALIBRATION_STEPS = ['open', 'pinch', 'topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const;
export type CalibrationStep = (typeof CALIBRATION_STEPS)[number];

export interface CalibrationSample {
  present: boolean;
  pinch: number;
  /** Cursor in the mirrored camera picture. */
  x: number;
  y: number;
  now: number;
}

interface Point { x: number; y: number }

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/**
 * Six short steps: open hand, pinch, then four comfortable corners. A step finishes
 * when the hand holds it steadily, so nothing needs to be clicked.
 */
export class CalibrationSession {
  private index = 0;
  private holdStart = -1;
  private anchor: Point = { x: 0, y: 0 };
  private samples: number[] = [];
  private openValue = 1;
  private pinchValue = 0.1;
  private readonly corners: Point[] = [];
  /** 0 to 1 within the current step. */
  progress = 0;
  /** What to change, when the current pose does not fit yet. */
  hint = '';

  get step(): CalibrationStep | 'done' {
    return CALIBRATION_STEPS[this.index] ?? 'done';
  }

  update(sample: CalibrationSample): void {
    const step = this.step;
    if (step === 'done') return;
    if (!sample.present) return this.restart('Show one hand to the camera');
    if (step === 'open' || step === 'pinch') {
      const fits = step === 'open' ? sample.pinch > 0.55 : sample.pinch < this.openValue * 0.55;
      if (!fits) {
        return this.restart(step === 'open' ? 'Spread your thumb and fingers wider' : 'Touch thumb and index fingertips together');
      }
      if (this.hold(sample, CALIBRATION.holdMs)) {
        if (step === 'open') this.openValue = median(this.samples);
        else this.pinchValue = median(this.samples);
        this.advance();
      }
      return;
    }
    const problem = this.cornerProblem(step, sample);
    if (problem) return this.restart(problem);
    if (Math.hypot(sample.x - this.anchor.x, sample.y - this.anchor.y) > CALIBRATION.stillRadius) this.holdStart = -1;
    if (this.hold(sample, CALIBRATION.cornerHoldMs)) {
      this.corners.push({ x: sample.x, y: sample.y });
      this.advance();
    }
  }

  result(): HandSettings | null {
    if (this.step !== 'done') return null;
    const [tl, tr, br, bl] = this.corners;
    const span = this.openValue - this.pinchValue;
    const at = (share: number): number => this.pinchValue + span * share;
    // Pull the edges in slightly so the screen edges are easy to reach.
    const left = (tl.x + bl.x) / 2;
    const right = (tr.x + br.x) / 2;
    const top = (tl.y + tr.y) / 2;
    const bottom = (bl.y + br.y) / 2;
    const insetX = (right - left) * 0.03;
    const insetY = (bottom - top) * 0.03;
    return {
      region: { left: left + insetX, right: right - insetX, top: top + insetY, bottom: bottom - insetY },
      pinch: { start: at(0.2), release: at(0.36), open: at(0.75) },
    };
  }

  private cornerProblem(step: CalibrationStep, p: Point): string {
    const [tl, tr, br] = this.corners;
    const { minWidth, minHeight } = CALIBRATION;
    if (step === 'topRight' && p.x < tl.x + minWidth) return 'Move your hand farther right';
    if (step === 'bottomRight' && p.y < tr.y + minHeight) return 'Move your hand lower';
    if (step === 'bottomRight' && p.x < tl.x + minWidth) return 'Stay on the right side';
    if (step === 'bottomLeft' && p.x > br.x - minWidth) return 'Move your hand farther left';
    if (step === 'bottomLeft' && p.y < tl.y + minHeight) return 'Keep your hand low';
    return '';
  }

  private hold(sample: CalibrationSample, needed: number): boolean {
    this.hint = '';
    if (this.holdStart < 0) {
      this.holdStart = sample.now;
      this.anchor = { x: sample.x, y: sample.y };
      this.samples = [];
    }
    this.samples.push(sample.pinch);
    this.progress = Math.min(1, (sample.now - this.holdStart) / needed);
    return this.progress >= 1;
  }

  private restart(hint: string): void {
    this.holdStart = -1;
    this.progress = 0;
    this.hint = hint;
  }

  private advance(): void {
    this.index++;
    this.restart('');
  }
}
