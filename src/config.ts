/** Every number that affects how the app feels lives in this file. */

export const VIEW = {
  /** Parts cannot be dragged farther away than this many times the current viewing distance. */
  maxDragFactor: 8,
  /** How strongly moving your hand toward the screen pushes a part away. */
  depthGain: 1.5,
  /** Arrow-key step in mm; with Shift, the fine step. */
  nudge: 10,
  nudgeFine: 1,
} as const;

export const CAMERA = {
  width: 640,
  height: 480,
  frameRate: 30,
  /** Below this many pictures per second, suggest more light. */
  lowFps: 20,
} as const;

export const DETECTOR = {
  numHands: 2,
  minHandDetectionConfidence: 0.6,
  minHandPresenceConfidence: 0.6,
  minTrackingConfidence: 0.5,
  /** Only for the main-thread fallback: shortest time between detections. */
  fallbackIntervalMs: 40,
  initTimeoutMs: 30000,
} as const;

/**
 * One Euro filter settings.
 * minCutoff: lower = steadier when still. beta: higher = less lag when moving fast.
 */
export const FILTERS = {
  landmarks: { minCutoff: 1.4, beta: 10, dCutoff: 1.5 },
  pinch: { minCutoff: 8, beta: 4, dCutoff: 4 },
  /** Push/pull depth is noisy on a webcam, so it is smoothed much more. */
  depth: { minCutoff: 0.6, beta: 0.4, dCutoff: 1 },
} as const;

export const TRACKING = {
  /** Hold position this long when a hand disappears, then release safely. */
  lostGraceMs: 200,
  /** If no camera frames arrive at all for this long, freeze the hands. */
  heldAfterMs: 120,
  /** Identity: how far (in picture widths) a hand may jump and still be the same hand. */
  maxJump: 0.35,
  /** Identity: cost of a left/right label mismatch, in picture widths. Small, because labels often flip while hands overlap. */
  labelPenalty: 0.03,
  /** Two detections closer than this (in palm sizes) are the same hand seen twice. */
  duplicateDistance: 0.25,
  /** Share of the 3D estimate in the pinch value; the rest is the flat picture. */
  pinchWorldWeight: 0.5,
  /** How quickly the cursor settles back on the fingertip after a pinch. */
  cursorReattachMs: 45,
  /** Fingers closing this fast (palm sizes per second) let go of the fingertip: gradually, then fully. */
  closingSpeed: [0.7, 1.8],
  /** Smooths 30 tracking updates per second into 60 drawn frames. */
  renderFollowMs: 25,
} as const;

export const GESTURE = {
  /** The pinch must last this long to count, which rejects one-frame flicker. */
  pinchConfirmMs: 25,
  releaseConfirmMs: 45,
  /** Pinch longer than this, or move farther than grabSlop, to grab instead of select. */
  grabHoldMs: 180,
  grabSlop: 0.012,
  /** A near miss within this many pixels still hits the part. */
  reachPx: 22,
} as const;

export const TWO_HANDS = {
  /** Hands must spread or close by this share before resizing starts. */
  scaleDeadZone: 0.06,
  /** Hands must turn by this many degrees before turning starts. */
  turnDeadZone: 8,
  /** Below this gap (pixels) the angle between the hands is not reliable. */
  minGapPx: 60,
} as const;

export const PALM = {
  /** Hold an open palm still this long to open the menu. */
  menuHoldMs: 700,
  /** Both palms open this long starts the selection box. */
  boxHoldMs: 350,
  /** The box ends when the palms stay closed this long without a pinch. */
  boxGraceMs: 700,
  /** Furthest the palm may drift while held (screen widths). */
  still: 0.035,
  /** After a pinch, the hand must move this far before the menu can open (screen widths). */
  leave: 0.1,
} as const;

/** Personal values. Calibration replaces these. */
export interface HandSettings {
  /** The part of the mirrored camera picture that covers the whole screen (0 to 1). */
  region: { left: number; top: number; right: number; bottom: number };
  /** Thumb-to-index distance divided by palm size. */
  pinch: { start: number; release: number; open: number };
}

export const DEFAULT_HAND_SETTINGS: HandSettings = {
  region: { left: 0.2, top: 0.15, right: 0.8, bottom: 0.65 },
  pinch: { start: 0.28, release: 0.42, open: 0.75 },
};

export const CALIBRATION = {
  holdMs: 1200,
  cornerHoldMs: 900,
  /** A hand counts as still while it stays inside this radius (picture widths). */
  stillRadius: 0.025,
  minWidth: 0.22,
  minHeight: 0.18,
} as const;
