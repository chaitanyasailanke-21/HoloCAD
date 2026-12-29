import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import type { Vec3 } from './model';

const euler = new Euler();
const tidy = (value: number): number => {
  const rounded = Math.round(value * 1e4) / 1e4;
  return Object.is(rounded, -0) ? 0 : rounded;
};

export const vec = (x: number, y: number, z: number): Vec3 => [tidy(x), tidy(y), tidy(z)];
export const add = (a: Vec3, b: Vec3): Vec3 => vec(a[0] + b[0], a[1] + b[1], a[2] + b[2]);
export const sub = (a: Vec3, b: Vec3): Vec3 => vec(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const scale = (a: Vec3, s: number): Vec3 => vec(a[0] * s, a[1] * s, a[2] * s);
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const distance = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const fromVector = (v: Vector3): Vec3 => vec(v.x, v.y, v.z);

export function toQuaternion(rotation: Vec3, out = new Quaternion()): Quaternion {
  euler.set(MathUtils.degToRad(rotation[0]), MathUtils.degToRad(rotation[1]), MathUtils.degToRad(rotation[2]), 'XYZ');
  return out.setFromEuler(euler);
}

export function toDegrees(q: Quaternion): Vec3 {
  euler.setFromQuaternion(q, 'XYZ');
  return vec(MathUtils.radToDeg(euler.x), MathUtils.radToDeg(euler.y), MathUtils.radToDeg(euler.z));
}

/** Applies a rotation and shift to a point. */
export function place(point: Vec3, position: Vec3, rotation: Vec3, mirrored = false): Vec3 {
  const v = new Vector3(mirrored ? -point[0] : point[0], point[1], point[2]).applyQuaternion(toQuaternion(rotation));
  return vec(v.x + position[0], v.y + position[1], v.z + position[2]);
}

export function matrixOf(position: Vec3, rotation: Vec3, mirrored: boolean, out = new Matrix4()): Matrix4 {
  return out.compose(
    new Vector3(...position), toQuaternion(rotation), new Vector3(mirrored ? -1 : 1, 1, 1),
  );
}
