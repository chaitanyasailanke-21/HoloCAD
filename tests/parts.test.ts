import { describe, expect, it } from 'vitest';
import { createProject, type Entity, type Project } from '../src/core/model';
import { makeEntity, reduceAll } from '../src/core/operations';
import { boundsOf, piecesOf, pinsOf } from '../src/geometry/entityGeometry';
import { combine, entitySolid, loadKernel } from '../src/geometry/kernel';
import { PARTS, resolveParams, searchParts, validateParams } from '../src/parts/registry';

const empty = createProject();
const make = (type: string, params = {}): Entity => makeEntity(empty, { type, params });
const usable = PARTS.filter((part) => part.type !== 'solid');

describe('every part in the library', () => {
  it.each(usable.map((part) => [part.type, part] as const))('%s builds closed solids with valid settings', async (_type, part) => {
    expect(validateParams(part, resolveParams(part, {}))).toBeNull();
    const kernel = await loadKernel();
    const entity = make(part.type);
    for (const { geometry } of piecesOf(entity, empty)) {
      const values = geometry.getAttribute('position').array;
      expect(values.length).toBeGreaterThan(0);
      expect(values.every(Number.isFinite)).toBe(true);
    }
    const solid = entitySolid(kernel, entity, empty);
    expect(solid.status()).toBe('NoError');
    expect(solid.volume()).toBeGreaterThan(0);
    solid.delete();
  });

  it('has unique types and pins with unique names', () => {
    expect(new Set(PARTS.map((part) => part.type)).size).toBe(PARTS.length);
    for (const part of usable) {
      const pins = pinsOf(make(part.type));
      expect(new Set(pins.map((pin) => pin.name)).size, part.type).toBe(pins.length);
      expect(new Set(pins.map((pin) => pin.position.join())).size, part.type).toBe(pins.length);
    }
  });

  it('offers every choice without errors', () => {
    for (const part of usable) {
      for (const param of part.params.filter((item) => item.choices)) {
        for (const value of param.choices!) expect(() => boundsOf(make(part.type, { [param.key]: value }), empty), `${part.type} ${value}`).not.toThrow();
      }
    }
  });
});

describe('sizes', () => {
  it('matches the requested dimensions', () => {
    const size = boundsOf(make('box', { width: 30, height: 40, depth: 50 }), empty);
    expect(size.max.x - size.min.x).toBeCloseTo(30);
    expect(size.max.y - size.min.y).toBeCloseTo(40);
    expect(size.max.z - size.min.z).toBeCloseTo(50);
    const gear = boundsOf(make('gear', { module: 2, teeth: 20 }), empty);
    expect(gear.max.x - gear.min.x).toBeCloseTo(44, 0);
  });

  it('refuses impossible settings', () => {
    expect(() => make('tube', { diameter: 10, wall: 6 })).toThrow(/wall/i);
    expect(() => make('plate', { holes: 4, inset: 2, holeDiameter: 8 })).toThrow(/edge/i);
    expect(() => make('box', { width: -5 })).toThrow(/smaller/i);
    expect(() => make('nonsense')).toThrow(/no part/i);
  });
});

describe('solid operations', () => {
  const at = (project: Project, ...items: Parameters<typeof makeEntity>[1][]): Project => reduceAll(project, items.map((entity) => ({ type: 'ADD', entity })));

  it('drills a true hole', async () => {
    const project = at(empty, { type: 'box', params: { width: 100, height: 20, depth: 100 } }, { type: 'cylinder', params: { diameter: 20, height: 60 } });
    const result = await combine('difference', project.entities, project);
    expect(result.volume).toBeGreaterThan(200000 - Math.PI * 100 * 20 - 1);
    expect(result.volume).toBeLessThan(200000 - Math.PI * 100 * 20 * 0.99);
  });

  it('joins and intersects', async () => {
    const project = at(empty, { type: 'box' }, { type: 'box', position: [50, 0, 0] });
    expect((await combine('union', project.entities, project)).volume).toBeCloseTo(1.5e6, -1);
    expect((await combine('intersection', project.entities, project)).volume).toBeCloseTo(0.5e6, -1);
  });

  it('explains when nothing would happen', async () => {
    const project = at(empty, { type: 'box' }, { type: 'box', position: [500, 0, 0] });
    await expect(combine('intersection', project.entities, project)).rejects.toThrow(/overlap/);
    await expect(combine('difference', project.entities, project)).rejects.toThrow(/touch/);
  });

  it('cuts real openings for doors and windows', async () => {
    const wall = { type: 'wall', id: 'w', params: { length: 4000, height: 2700, thickness: 150 } };
    const project = at(empty, wall, { type: 'door', host: 'w', params: { offset: -1000 } }, { type: 'window', host: 'w', params: { offset: 1000 } });
    const kernel = await loadKernel();
    const solid = entitySolid(kernel, project.entities[0], project);
    expect(solid.volume() / 150).toBeCloseTo(4000 * 2700 - 900 * 2100 - 1200 * 1200, -1);
    expect(solid.genus()).toBe(1);
  });
});

describe('search', () => {
  it('finds parts by name, keyword and workspace', () => {
    expect(searchParts('screw', 'machine').map((part) => part.type)).toContain('bolt');
    expect(searchParts('heart rate', 'electronics')[0].type).toBe('max30102');
    expect(searchParts('gear', 'architecture')).toHaveLength(0);
  });
});
