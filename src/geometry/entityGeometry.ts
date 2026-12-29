import * as THREE from 'three';
import { findEntity, type Entity, type Project, type Vec3 } from '../core/model';
import { matrixOf, place } from '../core/math3';
import { partDef } from '../parts/registry';
import type { Piece, PinDef, PortDef } from '../parts/types';
import { wallSegment, type Point } from './rooms';
import { piece } from './shapes';

export interface Placement {
  readonly position: Vec3;
  readonly rotation: Vec3;
}

/** Where an entity really is. Doors and windows take their place from their wall. */
export function placementOf(entity: Entity, project: Project): Placement {
  const wall = entity.host ? findEntity(project, entity.host) : undefined;
  if (!wall) return entity;
  const { offset, height, sill = 0 } = entity.params as { offset: number; height: number; sill?: number };
  const local: Vec3 = [Number(offset), -Number(wall.params.height) / 2 + Number(sill) + Number(height) / 2, 0];
  return { position: place(local, wall.position, wall.rotation), rotation: wall.rotation };
}

export interface Opening {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
}

/** Holes that doors and windows make in a wall, in wall coordinates and clipped to it. */
export function wallOpenings(wall: Entity, project: Project): Opening[] {
  const length = Number(wall.params.length) / 2;
  const height = Number(wall.params.height) / 2;
  const edge = 1;
  // Leaves room for a crossing wall to end at this one.
  const inset = Number(wall.params.thickness) + edge;
  const openings: Opening[] = [];
  for (const item of project.entities) {
    if (item.host !== wall.id || item.hidden) continue;
    const middle = Number(item.params.offset);
    const half = Number(item.params.width) / 2;
    const bottom = -height + Number(item.params.sill ?? 0);
    const opening = {
      left: Math.max(middle - half, -length + inset), right: Math.min(middle + half, length - inset),
      bottom: Math.max(bottom, -height), top: Math.min(bottom + Number(item.params.height), height - edge),
    };
    if (opening.right > opening.left && opening.top > opening.bottom) openings.push(opening);
  }
  return openings.sort((a, b) => a.left - b.left);
}

/** Overlapping openings become one, so the wall outline never crosses itself. */
function mergeOpenings(openings: readonly Opening[]): Opening[] {
  const result: Opening[] = [];
  for (const next of openings) {
    const hit = result.findIndex((o) => next.left <= o.right && next.right >= o.left && next.bottom <= o.top && next.top >= o.bottom);
    if (hit < 0) result.push(next);
    else {
      const o = result[hit];
      result[hit] = { left: Math.min(o.left, next.left), right: Math.max(o.right, next.right), bottom: Math.min(o.bottom, next.bottom), top: Math.max(o.top, next.top) };
    }
  }
  return result;
}

/**
 * How far each end of a wall grows or shrinks so corners meet cleanly. At a shared corner
 * the first wall fills it and the others stop at its face.
 */
export function wallEnds(wall: Entity, project: Project): [start: number, end: number] {
  const me = wallSegment(wall);
  const angle = (wall.rotation[1] * Math.PI) / 180;
  const result: [number, number] = [0, 0];
  let before = true;
  for (const other of project.entities) {
    if (other === wall) before = false;
    if (other === wall || other.type !== 'wall' || other.floor !== wall.floor || other.hidden) continue;
    if (Math.abs(Math.sin((other.rotation[1] * Math.PI) / 180 - angle)) < 0.5) continue;
    const s = wallSegment(other);
    [me.a, me.b].forEach((end, i) => {
      const corner = [s.a, s.b].some((q) => Math.hypot(q.x - end.x, q.z - end.z) < 5);
      if (corner) result[i] = before ? -s.half : Math.max(result[i], s.half);
      else if (distanceTo(end, s) < 5) result[i] = -s.half;
    });
  }
  return result;
}

function distanceTo(p: Point, s: { a: Point; b: Point }): number {
  const dx = s.b.x - s.a.x;
  const dz = s.b.z - s.a.z;
  const t = Math.min(1, Math.max(0, ((p.x - s.a.x) * dx + (p.z - s.a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(s.a.x + t * dx - p.x, s.a.z + t * dz - p.z);
}

/**
 * A wall with real holes. The face is split into a grid that lines up with every opening,
 * and only solid cells get surfaces. All edges match, so the mesh is always closed.
 */
function wallPieces(wall: Entity, project: Project): Piece[] {
  const x = Number(wall.params.length) / 2;
  const y = Number(wall.params.height) / 2;
  const z = Number(wall.params.thickness) / 2;
  const [start, end] = wallEnds(wall, project);
  const openings = mergeOpenings(wallOpenings(wall, project)).map((o) => (o.bottom > -y + 0.5 ? o : { ...o, bottom: -y }));
  const breaks = (values: number[]): number[] => [...new Set(values)].sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1] > 1e-3);
  const xs = breaks([Math.min(-x - start, -1), Math.max(x + end, 1), ...openings.flatMap((o) => [o.left, o.right])]);
  const ys = breaks([-y, y, ...openings.flatMap((o) => [o.bottom, o.top])]);
  const solid = (i: number, j: number): boolean => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const cx = (xs[i] + xs[i + 1]) / 2;
    const cy = (ys[j] + ys[j + 1]) / 2;
    return !openings.some((o) => cx > o.left && cx < o.right && cy > o.bottom && cy < o.top);
  };
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const quad = (normal: [number, number, number], ...corners: [number, number, number][]): void => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      positions.push(...corners[k]);
      normals.push(...normal);
      uvs.push(corners[k][0], corners[k][1]);
    }
  };
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      if (!solid(i, j)) continue;
      const [l, r, b, t] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
      quad([0, 0, 1], [l, b, z], [r, b, z], [r, t, z], [l, t, z]);
      quad([0, 0, -1], [r, b, -z], [l, b, -z], [l, t, -z], [r, t, -z]);
      if (!solid(i - 1, j)) quad([-1, 0, 0], [l, b, -z], [l, b, z], [l, t, z], [l, t, -z]);
      if (!solid(i + 1, j)) quad([1, 0, 0], [r, b, z], [r, b, -z], [r, t, -z], [r, t, z]);
      if (!solid(i, j - 1)) quad([0, -1, 0], [l, b, -z], [r, b, -z], [r, b, z], [l, b, z]);
      if (!solid(i, j + 1)) quad([0, 1, 0], [l, t, z], [r, t, z], [r, t, -z], [l, t, -z]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return [piece(geometry)];
}

function solidPieces(entity: Entity): Piece[] {
  if (!entity.solid) return [];
  const factor = Number(entity.params.scale ?? 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(entity.solid.positions.map((v) => v * factor), 3));
  geometry.setIndex([...entity.solid.indices]);
  return [piece(geometry)];
}

/** The solids that make up one entity, in its own coordinates. */
export function piecesOf(entity: Entity, project: Project): Piece[] {
  if (entity.solid) return solidPieces(entity);
  if (entity.type === 'wall') return wallPieces(entity, project);
  return partDef(entity.type)?.build(entity.params) ?? [];
}

/** Same text means same shape, so equal parts share one geometry on the graphics card. */
export function geometryKey(entity: Entity, project: Project): string {
  if (entity.solid) return `solid:${entity.id}:${entity.solid.positions.length}:${entity.solid.indices.length}:${entity.params.scale}`;
  const extra = entity.type === 'wall' ? JSON.stringify([wallOpenings(entity, project), wallEnds(entity, project)]) : '';
  return `${entity.type}:${JSON.stringify(entity.params)}:${extra}`;
}

export const pinsOf = (entity: Entity): PinDef[] => partDef(entity.type)?.pins?.(entity.params) ?? [];
export const portsOf = (entity: Entity): PortDef[] => partDef(entity.type)?.ports?.(entity.params) ?? [];

export function pinPosition(entity: Entity, project: Project, pin: PinDef): Vec3 {
  const at = placementOf(entity, project);
  return place(pin.position, at.position, at.rotation, entity.mirrored);
}

const localBounds = new Map<string, THREE.Box3>();

/** Size of an entity before it is placed. Remembered per shape. */
export function boundsOf(entity: Entity, project: Project): THREE.Box3 {
  const key = geometryKey(entity, project);
  let bounds = localBounds.get(key);
  if (!bounds) {
    bounds = new THREE.Box3();
    for (const { geometry } of piecesOf(entity, project)) {
      geometry.computeBoundingBox();
      bounds.union(geometry.boundingBox!);
      geometry.dispose();
    }
    if (localBounds.size > 2000) localBounds.clear();
    localBounds.set(key, bounds);
  }
  return bounds;
}

const matrix = new THREE.Matrix4();

/** Axis-aligned box around an entity in the world. */
export function worldBounds(entity: Entity, project: Project, out = new THREE.Box3()): THREE.Box3 {
  const at = placementOf(entity, project);
  return out.copy(boundsOf(entity, project)).applyMatrix4(matrixOf(at.position, at.rotation, entity.mirrored, matrix));
}

export function boundsOfMany(ids: Iterable<string>, project: Project): THREE.Box3 {
  const total = new THREE.Box3();
  const one = new THREE.Box3();
  for (const id of ids) {
    const entity = findEntity(project, id);
    if (entity) total.union(worldBounds(entity, project, one));
  }
  return total;
}
