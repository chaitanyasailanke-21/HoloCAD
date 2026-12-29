import type { Entity } from '../core/model';

export interface Point { readonly x: number; readonly z: number }
export interface Segment { a: Point; b: Point; half: number }

export interface Room {
  /** Inside corners, in mm. */
  readonly outline: readonly Point[];
  readonly center: Point;
  /** Usable floor area between the wall faces, in square mm. */
  readonly area: number;
}

export function wallSegment(wall: Entity): Segment {
  const angle = (wall.rotation[1] * Math.PI) / 180;
  const half = Number(wall.params.length) / 2;
  const dx = Math.cos(angle) * half;
  const dz = -Math.sin(angle) * half;
  const [x, , z] = wall.position;
  return { a: { x: x - dx, z: z - dz }, b: { x: x + dx, z: z + dz }, half: Number(wall.params.thickness) / 2 };
}

const near = (p: Point, q: Point, tolerance: number): boolean => Math.hypot(p.x - q.x, p.z - q.z) <= tolerance;
const cross = (ax: number, az: number, bx: number, bz: number): number => ax * bz - az * bx;

function projectOn(p: Point, s: Segment): { t: number; distance: number } {
  const dx = s.b.x - s.a.x;
  const dz = s.b.z - s.a.z;
  const t = ((p.x - s.a.x) * dx + (p.z - s.a.z) * dz) / (dx * dx + dz * dz || 1);
  return { t, distance: Math.hypot(s.a.x + t * dx - p.x, s.a.z + t * dz - p.z) };
}

export const polygonArea = (points: readonly Point[]): number =>
  points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + cross(p.x, p.z, q.x, q.z);
  }, 0) / 2;

/**
 * Finds closed rooms from walls of any angle. Walls are cut where they meet or cross,
 * then every enclosed loop is traced and shrunk by half the wall thickness.
 */
export function findRooms(walls: readonly Entity[]): Room[] {
  const segments = walls.map(wallSegment).filter((s) => !near(s.a, s.b, 1));
  const nodes: Point[] = [];
  const nodeOf = (p: Point, tolerance: number): number => {
    const found = nodes.findIndex((q) => near(p, q, tolerance));
    return found >= 0 ? found : nodes.push(p) - 1;
  };
  const edges = new Map<string, { from: number; to: number; half: number }>();

  for (const s of segments) {
    const cuts: { t: number; p: Point }[] = [{ t: 0, p: s.a }, { t: 1, p: s.b }];
    const dx = s.b.x - s.a.x;
    const dz = s.b.z - s.a.z;
    const length = Math.hypot(dx, dz);
    for (const other of segments) {
      if (other === s) continue;
      const tolerance = s.half + other.half + 5;
      const ox = other.b.x - other.a.x;
      const oz = other.b.z - other.a.z;
      const denominator = cross(dx, dz, ox, oz);
      if (Math.abs(denominator) > 1e-6 * length) {
        const t = cross(other.a.x - s.a.x, other.a.z - s.a.z, ox, oz) / denominator;
        const p = { x: s.a.x + t * dx, z: s.a.z + t * dz };
        const u = projectOn(p, other);
        const slack = tolerance / Math.hypot(ox, oz);
        if (t > -tolerance / length && t < 1 + tolerance / length && u.t > -slack && u.t < 1 + slack) cuts.push({ t, p });
      } else {
        for (const p of [other.a, other.b]) {
          const on = projectOn(p, s);
          if (on.distance < tolerance && on.t > 0 && on.t < 1) cuts.push({ t: on.t, p });
        }
      }
    }
    cuts.sort((p, q) => p.t - q.t);
    // A stub shorter than the wall thickness is just an overlapping corner.
    const ids: number[] = [];
    for (const cut of cuts) {
      const id = nodeOf(cut.p, s.half * 2 + 5);
      if (ids[ids.length - 1] !== id) ids.push(id);
    }
    for (let i = 1; i < ids.length; i++) {
      const key = [Math.min(ids[i - 1], ids[i]), Math.max(ids[i - 1], ids[i])].join('-');
      edges.set(key, { from: ids[i - 1], to: ids[i], half: Math.max(s.half, edges.get(key)?.half ?? 0) });
    }
  }

  const links = nodes.map((): { to: number; angle: number; half: number }[] => []);
  for (const { from, to, half } of edges.values()) {
    const angle = Math.atan2(nodes[to].z - nodes[from].z, nodes[to].x - nodes[from].x);
    links[from].push({ to, angle, half });
    links[to].push({ to: from, angle: angle > 0 ? angle - Math.PI : angle + Math.PI, half });
  }
  for (const list of links) list.sort((a, b) => a.angle - b.angle);

  const used = new Set<string>();
  const rooms: Room[] = [];
  for (let start = 0; start < nodes.length; start++) {
    for (const first of links[start]) {
      if (used.has(`${start}>${first.to}`)) continue;
      const loop: { node: number; half: number }[] = [];
      let from = start;
      let link = first;
      while (!used.has(`${from}>${link.to}`)) {
        used.add(`${from}>${link.to}`);
        loop.push({ node: from, half: link.half });
        const options = links[link.to];
        const back = options.findIndex((option) => option.to === from);
        from = link.to;
        // Always take the next wall clockwise, which walks around one enclosed area.
        link = options[(back - 1 + options.length) % options.length];
      }
      const corners = loop.map((item) => nodes[item.node]);
      if (polygonArea(corners) <= 1) continue;
      const outline = shrink(corners, loop.map((item) => item.half));
      const area = polygonArea(outline);
      if (area > 1e4) rooms.push({ outline, area, center: centroid(outline, area) });
    }
  }
  return rooms;
}

/** Moves every side inward by its own distance and finds the new corners. */
function shrink(corners: readonly Point[], halves: readonly number[]): Point[] {
  const count = corners.length;
  return corners.map((corner, i) => {
    const before = corners[(i - 1 + count) % count];
    const after = corners[(i + 1) % count];
    const u = unit(before, corner);
    const v = unit(corner, after);
    const h1 = halves[(i - 1 + count) % count];
    const h2 = halves[i];
    const p = { x: corner.x - u.z * h1, z: corner.z + u.x * h1 };
    const q = { x: corner.x - v.z * h2, z: corner.z + v.x * h2 };
    const denominator = cross(u.x, u.z, v.x, v.z);
    if (Math.abs(denominator) < 1e-6) return p;
    const t = cross(q.x - p.x, q.z - p.z, v.x, v.z) / denominator;
    return { x: p.x + u.x * t, z: p.z + u.z * t };
  });
}

function unit(a: Point, b: Point): Point {
  const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
}

function centroid(points: readonly Point[], area: number): Point {
  let x = 0;
  let z = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    const k = cross(p.x, p.z, q.x, q.z);
    x += (p.x + q.x) * k;
    z += (p.z + q.z) * k;
  });
  return { x: x / (6 * area), z: z / (6 * area) };
}
