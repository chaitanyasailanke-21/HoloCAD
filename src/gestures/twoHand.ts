import { TWO_HANDS } from '../config';

export interface PairPose { ax: number; ay: number; bx: number; by: number }
export interface PairChange {
  mode: 'undecided' | 'scale' | 'turn';
  /** Size compared with the start. Exactly 1 until the hands clearly spread or close. */
  factor: number;
  /** Clockwise as seen on screen. Exactly 0 until the hands clearly turn. */
  degrees: number;
  /** Movement of the midpoint, in pixels. */
  dx: number;
  dy: number;
}

const gap = (p: PairPose): number => Math.max(Math.hypot(p.bx - p.ax, p.by - p.ay), 1);
const direction = (p: PairPose): number => (Math.atan2(p.by - p.ay, p.bx - p.ax) * 180) / Math.PI;

/**
 * Reads two pinching hands as resizing or turning, never both. Whichever clearly
 * happens first wins until a hand lets go, and it starts from zero so nothing jumps.
 */
export class TwoHandGesture {
  readonly change: PairChange = { mode: 'undecided', factor: 1, degrees: 0, dx: 0, dy: 0 };
  private readonly start: PairPose;
  private baseGap: number;
  private baseAngle = 0;
  private lastAngle: number;
  private turned = 0;

  constructor(pose: PairPose) {
    this.start = { ...pose };
    this.baseGap = gap(pose);
    this.lastAngle = direction(pose);
  }

  update(pose: PairPose): PairChange {
    const { change, start } = this;
    change.dx = (pose.ax + pose.bx - start.ax - start.bx) / 2;
    change.dy = (pose.ay + pose.by - start.ay - start.by) / 2;
    const width = gap(pose);
    if (width >= TWO_HANDS.minGapPx) {
      // Adding small steps lets the hands turn past half a circle.
      const angle = direction(pose);
      this.turned += ((angle - this.lastAngle + 540) % 360) - 180;
      this.lastAngle = angle;
    }
    const ratio = width / this.baseGap;
    if (change.mode === 'undecided') {
      // The gesture that is further past its own dead zone wins.
      const spread = Math.abs(Math.log(ratio)) / Math.log(1 + TWO_HANDS.scaleDeadZone);
      const twist = Math.abs(this.turned) / TWO_HANDS.turnDeadZone;
      if (Math.max(spread, twist) < 1) return change;
      change.mode = spread >= twist ? 'scale' : 'turn';
      this.baseGap = width;
      this.baseAngle = this.turned;
    }
    if (change.mode === 'scale') change.factor = width / this.baseGap;
    else change.degrees = this.turned - this.baseAngle;
    return change;
  }
}
