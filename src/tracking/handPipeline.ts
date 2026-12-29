import { DETECTOR, FILTERS, TRACKING, type HandSettings } from '../config';
import {
  apparentScale, INDEX_KNUCKLE, INDEX_TIP, isOpenPalm, mapToScreen, MIDDLE_KNUCKLE, palmSize, pinchRatio, smoothstep,
  VALUES, WRIST,
} from './handMath';
import { assignHands, type Side } from './identity';
import { OneEuroFilter } from './oneEuro';

/** One detector result, packed for cheap transfer. Coordinates are not mirrored yet. */
export interface RawFrame {
  time: number;
  /** Picture width divided by height. */
  aspect: number;
  count: number;
  landmarks: Float32Array;
  world: Float32Array;
  sides: Side[];
  scores: number[];
}

/** absent: no hand. tracked: seen now. held: briefly lost, frozen in place. */
export type HandStatus = 'absent' | 'tracked' | 'held';

export class TrackedHand {
  status: HandStatus = 'absent';
  /** Smoothed, mirrored picture coordinates. */
  readonly landmarks = new Float32Array(VALUES);
  /** Cursor inside the mirrored camera picture. */
  /** Pinch value one frame ago, to see how fast the fingers close. */
  lastPinch = 1;
  camX = 0.5;
  camY = 0.5;
  /** Cursor on screen, 0 to 1. */
  x = 0.5;
  y = 0.5;
  pinch = 1;
  /** Apparent size, used for push/pull. */
  scale = 1;
  /** How sure the detector is, 0 to 1. */
  confidence = 0;
  openPalm = false;
  lastSeen = 0;

  // Working state for the pipeline.
  centerX = 0;
  centerY = 0;
  velocityX = 0;
  velocityY = 0;
  offsetX = 0;
  offsetY = 0;
  readonly pinchCell = new Float64Array(1);
  readonly scaleCell = new Float64Array(1);
  readonly landmarkFilter = new OneEuroFilter(VALUES, FILTERS.landmarks);
  readonly pinchFilter = new OneEuroFilter(1, FILTERS.pinch);
  readonly scaleFilter = new OneEuroFilter(1, FILTERS.depth);

  constructor(readonly side: Side) {}
}

interface Guess { side: Side; active: boolean; x: number; y: number }
interface Found { side: Side; x: number; y: number }

/**
 * Turns raw detections into two steady, identified hands. Has no camera or screen
 * dependency, so tests can feed it simulated frames.
 */
export class HandPipeline {
  readonly left = new TrackedHand('left');
  readonly right = new TrackedHand('right');
  readonly hands: readonly [TrackedHand, TrackedHand] = [this.left, this.right];
  aspect = 4 / 3;

  private readonly guesses: [Guess, Guess] = [
    { side: 'left', active: false, x: 0, y: 0 },
    { side: 'right', active: false, x: 0, y: 0 },
  ];
  private readonly found: Found[] = Array.from({ length: DETECTOR.numHands }, () => ({ side: 'left', x: 0, y: 0 }));
  private readonly assigned = new Int8Array(DETECTOR.numHands);

  constructor(public settings: HandSettings) {}

  ingest(frame: RawFrame): void {
    this.aspect = frame.aspect;
    this.mirror(frame);
    const count = this.dropDuplicate(frame);

    for (let i = 0; i < 2; i++) {
      const hand = this.hands[i];
      const guess = this.guesses[i];
      guess.active = hand.status !== 'absent' && frame.time - hand.lastSeen <= TRACKING.lostGraceMs;
      if (!guess.active) hand.status = 'absent';
      const ahead = Math.min(frame.time - hand.lastSeen, 100) / 1000;
      guess.x = hand.centerX + hand.velocityX * ahead;
      guess.y = hand.centerY + hand.velocityY * ahead;
    }
    for (let i = 0; i < count; i++) {
      this.found[i].side = frame.sides[i];
      this.found[i].x = center(frame.landmarks, i * VALUES);
      this.found[i].y = center(frame.landmarks, i * VALUES + 1);
    }
    assignHands(this.guesses, this.found, count, this.assigned);
    for (let i = 0; i < count; i++) {
      const track = this.assigned[i];
      if (track >= 0) this.updateHand(this.hands[track], frame, i);
    }
    for (const hand of this.hands) {
      if (hand.status === 'tracked' && hand.lastSeen !== frame.time) hand.status = 'held';
    }
    this.tick(frame.time);
  }

  /** Expires hands that were not seen, even when no frames arrive. Returns true if any changed. */
  tick(now: number): boolean {
    let changed = false;
    for (const hand of this.hands) {
      const missing = now - hand.lastSeen;
      if (hand.status === 'absent' || missing <= TRACKING.heldAfterMs) continue;
      const status = missing > TRACKING.lostGraceMs ? 'absent' : 'held';
      changed ||= status !== hand.status;
      hand.status = status;
    }
    return changed;
  }

  reset(): void {
    this.left.status = this.right.status = 'absent';
  }

  private mirror(frame: RawFrame): void {
    for (let i = 0; i < frame.count * VALUES; i += 3) frame.landmarks[i] = 1 - frame.landmarks[i];
  }

  /** MediaPipe sometimes reports one hand twice; keep the surer one. */
  private dropDuplicate(frame: RawFrame): number {
    if (frame.count < 2) return frame.count;
    const { landmarks, aspect } = frame;
    let sum = 0;
    for (let i = 0; i < VALUES; i += 3) {
      sum += Math.hypot((landmarks[i] - landmarks[VALUES + i]) * aspect, landmarks[i + 1] - landmarks[VALUES + i + 1]);
    }
    if (sum / (VALUES / 3) > palmSize(landmarks, aspect) * TRACKING.duplicateDistance) return 2;
    if (frame.scores[1] > frame.scores[0]) {
      landmarks.copyWithin(0, VALUES, VALUES * 2);
      frame.world.copyWithin(0, VALUES, VALUES * 2);
      frame.sides[0] = frame.sides[1];
      frame.scores[0] = frame.scores[1];
    }
    return 1;
  }

  private updateHand(hand: TrackedHand, frame: RawFrame, index: number): void {
    const base = index * VALUES;
    const isNew = hand.status === 'absent';
    const dt = Math.max((frame.time - hand.lastSeen) / 1000, 0.001);
    const found = this.found[index];
    if (isNew) {
      hand.landmarkFilter.reset();
      hand.pinchFilter.reset();
      hand.scaleFilter.reset();
      hand.velocityX = hand.velocityY = 0;
    } else {
      hand.velocityX += 0.6 * ((found.x - hand.centerX) / dt - hand.velocityX);
      hand.velocityY += 0.6 * ((found.y - hand.centerY) / dt - hand.velocityY);
    }
    hand.centerX = found.x;
    hand.centerY = found.y;

    hand.pinchCell[0] = pinchRatio(frame.landmarks, frame.world, base, frame.aspect, TRACKING.pinchWorldWeight);
    hand.scaleCell[0] = apparentScale(frame.landmarks, frame.world, base, frame.aspect);
    hand.pinchFilter.apply(hand.pinchCell, frame.time);
    hand.scaleFilter.apply(hand.scaleCell, frame.time);
    hand.pinch = hand.pinchCell[0];
    hand.scale = hand.scaleCell[0];

    for (let i = 0; i < VALUES; i++) hand.landmarks[i] = frame.landmarks[base + i];
    hand.landmarkFilter.apply(hand.landmarks, frame.time);
    this.updateCursor(hand, dt, isNew);
    hand.openPalm = isOpenPalm(hand.landmarks, frame.aspect);
    hand.confidence = frame.scores[index] ?? 0;
    hand.lastSeen = frame.time;
    hand.status = 'tracked';
  }

  /**
   * The cursor follows the index fingertip. Closing a pinch bends that finger, which
   * would drag the cursor off its target, so as the pinch closes the cursor rides on
   * the steadier knuckle instead, keeping the gap it had.
   */
  private updateCursor(hand: TrackedHand, dt: number, isNew: boolean): void {
    const points = hand.landmarks;
    const knuckleX = points[INDEX_KNUCKLE * 3];
    const knuckleY = points[INDEX_KNUCKLE * 3 + 1];
    const gapX = points[INDEX_TIP * 3] - knuckleX;
    const gapY = points[INDEX_TIP * 3 + 1] - knuckleY;
    if (isNew) {
      hand.offsetX = gapX;
      hand.offsetY = gapY;
    } else {
      const { release, open } = this.settings.pinch;
      const openness = smoothstep(hand.pinch, release, open);
      // Bending starts well before the pinch counts, so closing speed matters more than distance.
      const speed = dt > 0 ? (hand.lastPinch - hand.pinch) / dt : 0;
      const calm = 1 - smoothstep(speed, TRACKING.closingSpeed[0], TRACKING.closingSpeed[1]);
      const follow = calm * openness * (1 - Math.exp((-dt * 1000) / TRACKING.cursorReattachMs));
      hand.offsetX += follow * (gapX - hand.offsetX);
      hand.offsetY += follow * (gapY - hand.offsetY);
    }
    hand.lastPinch = hand.pinch;
    hand.camX = knuckleX + hand.offsetX;
    hand.camY = knuckleY + hand.offsetY;
    const { left, right, top, bottom } = this.settings.region;
    hand.x = mapToScreen(hand.camX, left, right);
    hand.y = mapToScreen(hand.camY, top, bottom);
  }
}

/** Middle of the palm on one axis. */
function center(points: Float32Array, base: number): number {
  return (points[base + WRIST * 3] + points[base + MIDDLE_KNUCKLE * 3]) / 2;
}
