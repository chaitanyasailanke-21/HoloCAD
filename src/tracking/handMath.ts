/** Pure hand geometry. A hand is 21 points stored as x, y, z, x, y, z, ... */

export const POINTS = 21;
export const VALUES = POINTS * 3;
export const WRIST = 0;
export const THUMB_TIP = 4;
export const INDEX_KNUCKLE = 5;
export const INDEX_TIP = 8;
export const MIDDLE_KNUCKLE = 9;
export const PINKY_KNUCKLE = 17;

/** Pairs of points joined by a bone, flattened. */
export const BONES: readonly number[] = [
  0, 1, 1, 2, 2, 3, 3, 4, 0, 5, 5, 6, 6, 7, 7, 8, 5, 9, 9, 10, 10, 11, 11, 12,
  9, 13, 13, 14, 14, 15, 15, 16, 13, 17, 0, 17, 17, 18, 18, 19, 19, 20,
];

type Points = ArrayLike<number>;

/** Flat (picture) distance in units of picture height. */
export function flatDistance(p: Points, a: number, b: number, aspect: number, base = 0): number {
  const i = base + a * 3;
  const j = base + b * 3;
  return Math.hypot((p[i] - p[j]) * aspect, p[i + 1] - p[j + 1]);
}

export function distance3(p: Points, a: number, b: number, base = 0): number {
  const i = base + a * 3;
  const j = base + b * 3;
  return Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2]);
}

/** Palm size in the picture. The larger of length and width survives a tilted hand. */
export function palmSize(p: Points, aspect: number, base = 0): number {
  return Math.max(
    flatDistance(p, WRIST, MIDDLE_KNUCKLE, aspect, base),
    flatDistance(p, INDEX_KNUCKLE, PINKY_KNUCKLE, aspect, base) * 1.25,
    1e-4,
  );
}

/**
 * Thumb-to-index distance divided by palm size, the same at any distance from the
 * camera. It mixes the flat picture with MediaPipe's 3D estimate, so fingertips that
 * only line up from the camera's viewpoint do not count as a pinch.
 */
export function pinchRatio(
  image: Points, world: Points, base: number, aspect: number, worldWeight: number,
): number {
  const flat = flatDistance(image, THUMB_TIP, INDEX_TIP, aspect, base) / palmSize(image, aspect, base);
  const solid =
    distance3(world, THUMB_TIP, INDEX_TIP, base) / Math.max(distance3(world, WRIST, MIDDLE_KNUCKLE, base), 1e-4);
  return flat * (1 - worldWeight) + solid * worldWeight;
}

/**
 * How big the hand looks compared with its real size: larger means closer to the
 * camera. Comparing with the 3D estimate keeps tilting from looking like depth.
 */
export function apparentScale(image: Points, world: Points, base: number, aspect: number): number {
  const seen =
    flatDistance(image, WRIST, INDEX_KNUCKLE, aspect, base) +
    flatDistance(image, WRIST, PINKY_KNUCKLE, aspect, base) +
    flatDistance(image, INDEX_KNUCKLE, PINKY_KNUCKLE, aspect, base);
  const real =
    flatDistance(world, WRIST, INDEX_KNUCKLE, 1, base) +
    flatDistance(world, WRIST, PINKY_KNUCKLE, 1, base) +
    flatDistance(world, INDEX_KNUCKLE, PINKY_KNUCKLE, 1, base);
  return seen / Math.max(real, 0.02);
}

/** Maps one axis of the comfortable camera area onto the full screen, 0 to 1. */
export function mapToScreen(value: number, from: number, to: number): number {
  return Math.min(1, Math.max(0, (value - from) / (to - from)));
}

/** 0 below `from`, 1 above `to`, smooth in between. */
export function smoothstep(value: number, from: number, to: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

const FINGERS = [[8, 6, 5], [12, 10, 9], [16, 14, 13], [20, 18, 17]] as const;

/** All four fingers straight and spread from a fist, with the thumb away from the index finger. */
export function isOpenPalm(p: Points, aspect: number): boolean {
  const size = palmSize(p, aspect);
  const straight = FINGERS.every(([tip, middle, knuckle]) =>
    flatDistance(p, tip, WRIST, aspect) > flatDistance(p, middle, WRIST, aspect) * 1.12 && flatDistance(p, tip, knuckle, aspect) > size * 0.55);
  return straight && flatDistance(p, THUMB_TIP, INDEX_TIP, aspect) > size * 0.6;
}
