import { Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import { createProject, findEntity, type Entity, type Project } from '../src/core/model';
import { reduceAll, type Operation } from '../src/core/operations';
import { ProjectStore } from '../src/core/store';
import { boundsOf, boundsOfMany, placementOf, portsOf, worldBounds } from '../src/geometry/entityGeometry';
import { entitySolid, loadKernel } from '../src/geometry/kernel';
import { findRooms } from '../src/geometry/rooms';
import { alignOps, circularArrayOps, duplicateOps, linearArrayOps, mirrorOps, moveOps, rotateOps, scaleOps, turn } from '../src/geometry/transforms';
import { snapDelta, snapToPort } from '../src/tools/snapping';
import { TransformSession } from '../src/tools/transformSession';
import { place } from '../src/core/math3';

const add = (entity: Partial<Entity> & { type: string }): Operation => ({ type: 'ADD', entity });
const build = (...ops: Operation[]): Project => reduceAll(createProject(), ops);
const get = (project: Project, id: string): Entity => findEntity(project, id)!;
const wall = (id: string, x1: number, z1: number, x2: number, z2: number): Operation => add({
  id, type: 'wall', params: { length: Math.hypot(x2 - x1, z2 - z1), height: 2700, thickness: 200 },
  position: [(x1 + x2) / 2, 1350, (z1 + z2) / 2], rotation: [0, (-Math.atan2(z2 - z1, x2 - x1) * 180) / Math.PI, 0],
});
const room = (): Project => build(wall('a', 0, 0, 5000, 0), wall('b', 5000, 0, 5000, 4000), wall('c', 5000, 4000, 0, 4000), wall('d', 0, 4000, 0, 0));

describe('moving and turning', () => {
  it('moves attached parts along and leaves locked parts', () => {
    const project = build(add({ id: 'a', type: 'box' }), add({ id: 'b', type: 'box', parent: 'a' }), add({ id: 'c', type: 'box', parent: 'a', locked: true }));
    const moved = reduceAll(project, moveOps(project, ['a'], [10, 0, 0]));
    expect(['a', 'b', 'c'].map((id) => get(moved, id).position[0])).toEqual([10, 10, 0]);
  });
  it('turns a group about its pivot and obeys a rotation constraint', () => {
    const project = build(add({ id: 'a', type: 'box', position: [100, 0, 0] }), add({ id: 'b', type: 'box', axis: 'y' }));
    const turned = reduceAll(project, rotateOps(project, ['a', 'b'], turn('y', 90), [0, 0, 0]));
    expect(get(turned, 'a').position).toEqual([0, 0, -100]);
    const blocked = reduceAll(project, rotateOps(project, ['b'], turn('x', 45), [0, 0, 0]));
    expect(get(blocked, 'b').rotation).toEqual([0, 0, 0]);
  });
  it('slides a door inside its wall and never past the end', () => {
    const project = build(wall('w', 0, 0, 0, 4000), add({ id: 'd', type: 'door', host: 'w' }));
    const moved = reduceAll(project, moveOps(project, ['d'], [300, 0, 500]));
    expect(get(moved, 'd').params.offset).toBe(500);
    expect(placementOf(get(moved, 'd'), moved).position).toEqual([0, 1050, 2500]);
    expect(get(reduceAll(project, moveOps(project, ['d'], [0, 0, 99999])), 'd').params.offset).toBe(1550);
  });
});

describe('sizes', () => {
  it('scales real dimensions, and refuses real components', () => {
    const project = build(add({ id: 'a', type: 'cylinder', params: { diameter: 40, height: 100 } }), add({ id: 'b', type: 'bolt' }));
    const bigger = reduceAll(project, scaleOps(project, ['a'], 1.5, [0, 0, 0]));
    expect(get(bigger, 'a').params).toMatchObject({ diameter: 60, height: 150 });
    expect(get(reduceAll(project, scaleOps(project, ['a'], 2, [0, 0, 0], 'y')), 'a').params).toMatchObject({ diameter: 40, height: 200 });
    expect(() => scaleOps(project, ['b'], 2, [0, 0, 0])).toThrow(/real size/);
  });
  it('makes one undo step from a whole two-hand session', () => {
    const store = new ProjectStore();
    store.run('Add', [add({ id: 'a', type: 'box' })]);
    store.select(['a']);
    const session = new TransformSession(store);
    for (let i = 1; i <= 10; i++) session.update({ factor: 1 + i / 10, axis: 'y', degrees: i * 3 });
    session.commit('Resize');
    expect(store.project.entities[0].params.width).toBe(200);
    expect(store.project.entities[0].rotation[1]).toBeCloseTo(30);
    store.undo();
    expect(store.project.entities[0].params.width).toBe(100);
    expect(store.history.labels().done).toHaveLength(1);
  });
});

describe('copies', () => {
  const project = build(add({ id: 'a', type: 'bracket', position: [50, 0, 20], rotation: [10, 20, 30] }));
  it.each(['x', 'y', 'z'] as const)('mirrors across %s exactly', (axis) => {
    const { ops, ids } = mirrorOps(project, ['a'], axis);
    const both = reduceAll(project, ops);
    const [one, two] = [worldBounds(get(both, 'a'), both), worldBounds(get(both, ids[0]), both)];
    const plane = one.max[axis] + 10;
    expect(two.min[axis]).toBeCloseTo(2 * plane - one.max[axis], 2);
    expect(two.max[axis]).toBeCloseTo(2 * plane - one.min[axis], 2);
    for (const other of ['x', 'y', 'z'] as const) if (other !== axis) expect(two.min[other]).toBeCloseTo(one.min[other], 2);
  });
  it('makes line and circle patterns', () => {
    expect(linearArrayOps(project, ['a'], 5, [100, 0, 0]).ids).toHaveLength(4);
    const ring = circularArrayOps(project, ['a'], 4, 'y', [0, 0, 0]);
    const all = reduceAll(project, ring.ops);
    for (const id of ring.ids) expect(Math.hypot(get(all, id).position[0], get(all, id).position[2])).toBeCloseTo(Math.hypot(50, 20), 2);
  });
  it('copies wires between copied parts', () => {
    const wired = build(add({ id: 'r', type: 'resistor' }), add({ id: 'l', type: 'led' }), { type: 'CONNECT', from: { entity: 'r', pin: '2' }, to: { entity: 'l', pin: 'A' } });
    expect(reduceAll(wired, duplicateOps(wired, ['r', 'l']).ops).wires).toHaveLength(2);
  });
  it('aligns to the first part', () => {
    const two = build(add({ id: 'a', type: 'box' }), add({ id: 'b', type: 'box', params: { width: 20 }, position: [300, 0, 0] }));
    expect(get(reduceAll(two, alignOps(two, ['a', 'b'], 'x', 'min')), 'b').position[0]).toBe(-40);
  });
});

describe('snapping', () => {
  const project = build(add({ id: 'a', type: 'box' }), add({ id: 'b', type: 'box', position: [300, 0, 0] }));
  it('snaps to a face and falls back to the grid', () => {
    const near = snapDelta(project, ['b'], [-196, 0, 37], 6, 10);
    expect(near.delta[0]).toBe(-200);
    expect(near.delta[2]).toBe(40);
    expect(snapDelta(project, ['b'], [13, 0, 4], 2, 10, { x: true, y: false, z: true })).toMatchObject({ delta: [10, 0, 0] });
  });
  it('joins pipe ends exactly', () => {
    const pipes = build(add({ id: 'p', type: 'pipe', params: { length: 500 } }), add({ id: 'e', type: 'elbow', position: [8, 262, -5], rotation: [0, 0, 7] }));
    const joined = reduceAll(pipes, snapToPort(pipes, 'e', 40)!);
    const elbow = get(joined, 'e');
    const start = portsOf(elbow)[0];
    expect(place(start.position, elbow.position, elbow.rotation)).toEqual([0, 250, 0]);
    expect(new Quaternion().identity()).toBeDefined();
    expect(snapToPort(pipes, 'e', 2)).toBeNull();
  });
});

describe('rooms and walls', () => {
  it('measures the inside of a room', () => {
    const rooms = findRooms(room().entities);
    expect(rooms).toHaveLength(1);
    expect(rooms[0].area).toBeCloseTo(4800 * 3800, -2);
  });
  it('splits rooms at a dividing wall and ignores open shapes', () => {
    const divided = reduceAll(room(), [wall('m', 2500, 0, 2500, 4000)]);
    const rooms = findRooms(divided.entities);
    expect(rooms.map((r) => Math.round(r.area / 1e4) / 100)).toEqual([8.74, 8.74]);
    expect(findRooms(room().entities.slice(0, 3))).toHaveLength(0);
  });
  it('joins corners without gaps or overlaps', async () => {
    const project = room();
    const kernel = await loadKernel();
    const solids = project.entities.map((entity) => entitySolid(kernel, entity, project));
    const total = solids.reduce((sum, solid) => sum + solid.volume(), 0);
    const joined = kernel.Manifold.union(solids).volume();
    expect(total).toBeCloseTo(joined, -3);
    expect(joined).toBeCloseTo((5200 * 4200 - 4800 * 3800) * 2700, -4);
    const box = boundsOfMany(project.entities.map((entity) => entity.id), project);
    expect(box.min.x).toBeCloseTo(-100, 1);
  });
});

describe('drawn shapes', () => {
  it('extrudes and revolves, and refuses crossing outlines', () => {
    const points = '0,0 40,0 40,10 0,10';
    const project = build(add({ id: 'a', type: 'profile', params: { points, make: 'Revolve', radius: 5 } }));
    const size = boundsOf(get(project, 'a'), project);
    expect(size.max.x).toBeCloseTo(45);
    expect(() => build(add({ type: 'profile', params: { points: '0,0 10,10 10,0 0,10' } }))).toThrow(/crosses/);
  });
});
