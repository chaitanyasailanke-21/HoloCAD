import { TRACKING } from '../config';

export type Side = 'left' | 'right';

export interface TrackGuess {
  readonly side: Side;
  readonly active: boolean;
  /** Where this hand should be now, in mirrored picture coordinates. */
  readonly x: number;
  readonly y: number;
}

export interface Detection {
  readonly side: Side;
  readonly x: number;
  readonly y: number;
}

const DROP_COST = 10;

/** Cost of saying "this detection is that track", in picture widths. */
function cost(track: TrackGuess, detection: Detection): number {
  const label = track.side === detection.side ? 0 : TRACKING.labelPenalty;
  if (!track.active) return TRACKING.maxJump + label;
  const distance = Math.hypot(track.x - detection.x, track.y - detection.y);
  return distance > TRACKING.maxJump ? Infinity : distance + label;
}

/**
 * Decides which tracked hand each detection belongs to by trying every pairing and
 * keeping the cheapest. Predicted position matters most, the left/right label breaks
 * ties, so identities survive crossing hands. Writes a track index, or -1, per
 * detection into `out`.
 */
export function assignHands(
  tracks: readonly [TrackGuess, TrackGuess], detections: readonly Detection[], count: number, out: Int8Array,
): void {
  out.fill(-1);
  if (count === 0) return;
  let best = Infinity;
  for (let a = -1; a < 2; a++) {
    const costA = a < 0 ? DROP_COST : cost(tracks[a], detections[0]);
    if (count === 1) {
      if (costA < best) {
        best = costA;
        out[0] = a;
      }
      continue;
    }
    for (let b = -1; b < 2; b++) {
      if (a >= 0 && a === b) continue;
      const total = costA + (b < 0 ? DROP_COST : cost(tracks[b], detections[1]));
      if (total < best) {
        best = total;
        out[0] = a;
        out[1] = b;
      }
    }
  }
}
