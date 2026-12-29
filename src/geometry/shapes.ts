import * as THREE from 'three';
import { mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Piece } from '../parts/types';

/** Small toolbox for building closed solids in millimetres. */

const CREASE = THREE.MathUtils.degToRad(35);
export const ROUND = 40;

export const piece = (geometry: THREE.BufferGeometry, color?: number): Piece => ({ geometry, color });

/** Volume of a closed mesh; negative when its faces point inward. */
export function signedVolume(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const count = index ? index.count : position.count;
  let sum = 0;
  for (let i = 0; i < count; i += 3) {
    const a = index ? index.getX(i) : i;
    const b = index ? index.getX(i + 1) : i + 1;
    const c = index ? index.getX(i + 2) : i + 2;
    const ax = position.getX(a), ay = position.getY(a), az = position.getZ(a);
    const bx = position.getX(b), by = position.getY(b), bz = position.getZ(b);
    const cx = position.getX(c), cy = position.getY(c), cz = position.getZ(c);
    sum += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return sum / 6;
}

/** Makes faces point outward and gives crisp edges with smooth curves. */
function finish(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.deleteAttribute('uv');
  geometry.deleteAttribute('normal');
  let solid = mergeVertices(geometry, 1e-4);
  if (signedVolume(solid) < 0) {
    const index = solid.getIndex()!;
    for (let i = 0; i < index.count; i += 3) {
      const swap = index.getX(i);
      index.setX(i, index.getX(i + 1));
      index.setX(i + 1, swap);
    }
  }
  solid.computeVertexNormals();
  solid = toCreasedNormals(solid, CREASE);
  return solid;
}

export function box(w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  geometry.deleteAttribute('uv');
  return geometry.translate(x, y, z);
}

export function roundedBox(w: number, h: number, d: number, radius: number): THREE.BufferGeometry {
  const r = Math.min(radius, w / 2.01, h / 2.01, d / 2.01);
  if (r <= 0.01) return box(w, h, d);
  return finish(new RoundedBoxGeometry(w, h, d, 4, r));
}

/** Turns a closed outline around the vertical axis. Points are [radius, height]. */
export function lathe(outline: readonly (readonly [number, number])[], segments = ROUND): THREE.BufferGeometry {
  const points = [...outline, outline[0]].map(([r, y]) => new THREE.Vector2(Math.max(r, 0), y));
  return finish(new THREE.LatheGeometry(points, segments));
}

export function cylinder(radius: number, height: number, x = 0, y = 0, z = 0, segments = ROUND): THREE.BufferGeometry {
  return cone(radius, radius, height, segments).translate(x, y, z);
}

export function cone(bottom: number, top: number, height: number, segments = ROUND): THREE.BufferGeometry {
  return finish(new THREE.CylinderGeometry(top, bottom, height, segments));
}

export function tube(outer: number, inner: number, height: number, x = 0, y = 0, z = 0, segments = ROUND): THREE.BufferGeometry {
  const h = height / 2;
  if (inner <= 0) return cylinder(outer, height, x, y, z, segments);
  return lathe([[inner, -h], [outer, -h], [outer, h], [inner, h]], segments).translate(x, y, z);
}

export function sphere(radius: number): THREE.BufferGeometry {
  return finish(new THREE.SphereGeometry(radius, ROUND, 24));
}

export function torus(radius: number, thickness: number): THREE.BufferGeometry {
  return finish(new THREE.TorusGeometry(radius, thickness, 20, 56).rotateX(Math.PI / 2));
}

/** Extrudes a flat outline by `depth`, centred on its own plane (XY), facing Z. */
export function extrude(shape: THREE.Shape, depth: number, curveSegments = 20): THREE.BufferGeometry {
  return finish(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments }).translate(0, 0, -depth / 2));
}

/** Extrudes a flat outline upward: outline x stays x, outline y becomes -z. */
export function extrudeUp(shape: THREE.Shape, height: number): THREE.BufferGeometry {
  return extrude(shape, height).rotateX(-Math.PI / 2);
}

export function polygon(points: readonly (readonly [number, number])[]): THREE.Shape {
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
}

export function regular(sides: number, radius: number, turn = 0): THREE.Shape {
  return polygon(Array.from({ length: sides }, (_, i) => {
    const angle = turn + (i * 2 * Math.PI) / sides;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  }));
}

export function rectangle(w: number, d: number, corner = 0): THREE.Shape {
  const x = w / 2;
  const y = d / 2;
  const r = Math.min(corner, x * 0.99, y * 0.99);
  const shape = new THREE.Shape();
  if (r <= 0) return polygon([[-x, -y], [x, -y], [x, y], [-x, y]]);
  shape.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return shape;
}

export function punch(shape: THREE.Shape, x: number, y: number, radius: number): void {
  if (radius <= 0) return;
  shape.holes.push(new THREE.Path().absarc(x, y, radius, 0, Math.PI * 2, true));
}

/** Where `count` holes go on a rectangle: centre, pair, corners, or spread around the border. */
export function holeLayout(count: number, w: number, d: number, inset: number): [number, number][] {
  const x = Math.max(w / 2 - inset, 0);
  const y = Math.max(d / 2 - inset, 0);
  if (count <= 0) return [];
  if (count === 1) return [[0, 0]];
  if (count === 2) return w >= d ? [[-x, 0], [x, 0]] : [[0, -y], [0, y]];
  if (count === 4) return [[-x, -y], [x, -y], [x, y], [-x, y]];
  const perimeter = 4 * (x + y);
  return Array.from({ length: count }, (_, i) => {
    let at = (i * perimeter) / count;
    if (at < 2 * x) return [-x + at, -y];
    at -= 2 * x;
    if (at < 2 * y) return [x, -y + at];
    at -= 2 * y;
    if (at < 2 * x) return [x - at, y];
    return [-x, y - (at - 2 * x)];
  });
}

/** Sweeps a round section along a path. With `inner` above 0 the result is a pipe. Ends are closed. */
export function sweep(path: readonly THREE.Vector3[], outer: number, inner = 0, sides = 20): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const curve = path.map((p) => p.clone());
  const tangent = (i: number): THREE.Vector3 =>
    curve[Math.min(i + 1, curve.length - 1)].clone().sub(curve[Math.max(i - 1, 0)]).normalize();
  const first = tangent(0);
  let normal = new THREE.Vector3(Math.abs(first.y) > 0.9 ? 1 : 0, Math.abs(first.y) > 0.9 ? 0 : 1, 0);
  const radii = inner > 0 ? [outer, inner] : [outer];
  const ring = (i: number, r: number): number => (i * radii.length + r) * sides;
  curve.forEach((point, i) => {
    const t = tangent(i);
    normal = normal.sub(t.clone().multiplyScalar(normal.dot(t))).normalize();
    const side = t.clone().cross(normal);
    for (const radius of radii) {
      for (let s = 0; s < sides; s++) {
        const angle = (s * 2 * Math.PI) / sides;
        const p = point.clone().addScaledVector(normal, Math.cos(angle) * radius).addScaledVector(side, Math.sin(angle) * radius);
        positions.push(p.x, p.y, p.z);
      }
    }
  });
  const quad = (a: number, b: number, c: number, d: number): void => void indices.push(a, b, c, a, c, d);
  const last = curve.length - 1;
  for (let s = 0; s < sides; s++) {
    const n = (s + 1) % sides;
    for (let i = 0; i < last; i++) {
      quad(ring(i, 0) + s, ring(i, 0) + n, ring(i + 1, 0) + n, ring(i + 1, 0) + s);
      if (inner > 0) quad(ring(i, 1) + n, ring(i, 1) + s, ring(i + 1, 1) + s, ring(i + 1, 1) + n);
    }
    if (inner > 0) {
      quad(ring(0, 1) + s, ring(0, 1) + n, ring(0, 0) + n, ring(0, 0) + s);
      quad(ring(last, 0) + s, ring(last, 0) + n, ring(last, 1) + n, ring(last, 1) + s);
    } else if (s > 0 && s < sides - 1) {
      indices.push(ring(0, 0), ring(0, 0) + n, ring(0, 0) + s, ring(last, 0), ring(last, 0) + s, ring(last, 0) + n);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return finish(geometry);
}
