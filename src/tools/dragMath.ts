import type { Ray, Vector3 } from 'three';

export type MoveMode = 'ground' | 'facing' | 'depth';

/**
 * Where a ray meets a plane. Returns false, leaving `out` alone, when the ray is
 * nearly parallel to the plane, points away, or lands beyond `maxDistance`; this
 * stops a part shooting off to the horizon.
 */
export function rayPlanePoint(
  ray: Ray, planePoint: Vector3, planeNormal: Vector3, maxDistance: number, out: Vector3,
): boolean {
  const denominator = ray.direction.dot(planeNormal);
  if (Math.abs(denominator) < 0.03) return false;
  const distance = (planePoint.dot(planeNormal) - ray.origin.dot(planeNormal)) / denominator;
  if (distance <= 0 || distance > maxDistance) return false;
  out.copy(ray.direction).multiplyScalar(distance).add(ray.origin);
  return true;
}

/**
 * Push/pull: moving the hand toward the screen (it looks bigger, ratio above 1)
 * pushes the part away from you.
 */
export function depthDistance(
  startDistance: number, scaleRatio: number, gain: number, min: number, max: number,
): number {
  return Math.min(max, Math.max(min, startDistance * Math.pow(Math.max(scaleRatio, 0.01), gain)));
}

/**
 * Turns a view direction level with the ground, so lifting goes straight up and
 * pushing never sinks a part into the floor. Looking steeply down, it is unchanged.
 */
export function levelDirection(direction: Vector3): Vector3 {
  direction.normalize();
  if (Math.abs(direction.y) < 0.9) direction.y = 0;
  return direction.normalize();
}
