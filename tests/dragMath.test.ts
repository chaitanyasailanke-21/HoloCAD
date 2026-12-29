import { Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { depthDistance, levelDirection, rayPlanePoint } from '../src/tools/dragMath';

const up = new Vector3(0, 1, 0);
const ground = new Vector3(0, 0, 0);

describe('rayPlanePoint', () => {
  it('finds the point on the ground', () => {
    const out = new Vector3();
    const ray = new Ray(new Vector3(0, 100, 100), new Vector3(0, -1, -1).normalize());
    expect(rayPlanePoint(ray, ground, up, 5000, out)).toBe(true);
    expect(out.length()).toBeCloseTo(0);
  });

  it.each([
    ['parallel to the plane', new Vector3(0, 0, -1)],
    ['pointing away', new Vector3(0, 1, 0)],
    ['landing too far away', new Vector3(0, -0.04, -1).normalize()],
  ])('refuses a ray %s', (_name, direction) => {
    const out = new Vector3(7, 7, 7);
    expect(rayPlanePoint(new Ray(new Vector3(0, 100, 0), direction), ground, up, 1000, out)).toBe(false);
    expect(out.toArray()).toEqual([7, 7, 7]);
  });
});

describe('depthDistance', () => {
  it('stays put when the hand has not moved, pushes when it nears the screen', () => {
    expect(depthDistance(500, 1, 1.5, 80, 5000)).toBe(500);
    expect(depthDistance(500, 1.2, 1.5, 80, 5000)).toBeGreaterThan(500);
    expect(depthDistance(500, 0.8, 1.5, 80, 5000)).toBeLessThan(500);
  });
  it('stays within limits', () => {
    expect(depthDistance(500, 100, 1.5, 80, 5000)).toBe(5000);
    expect(depthDistance(500, 0, 1.5, 80, 5000)).toBe(80);
  });
});

describe('levelDirection', () => {
  it('flattens a normal view but keeps a steep one', () => {
    expect(levelDirection(new Vector3(0, -0.6, -0.8)).toArray()).toEqual([0, 0, -1]);
    expect(levelDirection(new Vector3(0, -300, -400)).toArray()).toEqual([0, 0, -1]);
    expect(levelDirection(new Vector3(0, -1, 0)).y).toBe(-1);
  });
});
