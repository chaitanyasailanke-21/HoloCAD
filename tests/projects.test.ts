import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { checkCircuit } from '../src/circuits/rules';
import { simulate } from '../src/circuits/spice';
import { createProject, type Project } from '../src/core/model';
import { reduceAll } from '../src/core/operations';
import { exportStl } from '../src/exporters/models';
import { planSvg } from '../src/exporters/plan';
import { measurementReport } from '../src/exporters/report';
import { placementOf, portsOf, worldBounds } from '../src/geometry/entityGeometry';
import { findRooms } from '../src/geometry/rooms';
import { ProjectLibrary } from '../src/projects/library';
import { openProject, parseProjectFile, serialize } from '../src/projects/schema';
import { TEMPLATES } from '../src/projects/templates';
import { place } from '../src/core/math3';

const template = (id: string): Project => TEMPLATES.find((item) => item.id === id)!.build();

describe('saving and opening', () => {
  it.each(TEMPLATES.map((item) => item.id))('%s survives a save and open unchanged', (id) => {
    const project = template(id);
    const { project: again, warnings } = parseProjectFile(serialize(project));
    expect(warnings).toEqual([]);
    expect([...again.entities].sort((a, b) => a.id.localeCompare(b.id))).toEqual([...project.entities].sort((a, b) => a.id.localeCompare(b.id)));
    expect(again.wires).toEqual(project.wires);
  });
  it('upgrades version 1 files', () => {
    const { project } = openProject({ schema: 1, name: 'Old', parts: [{ type: 'box', name: 'Cube', position: [1, 2, 3] }] });
    expect(project).toMatchObject({ schema: 2, name: 'Old' });
    expect(project.entities[0]).toMatchObject({ name: 'Cube', position: [1, 2, 3], locked: false });
  });
  it('skips damaged parts and keeps the rest', () => {
    const { project, warnings } = openProject({ schema: 2, name: 'x', entities: [
      { type: 'box', params: { width: 'NaN' } }, { type: 'evil', name: 'Unknown' }, { type: 'solid', solid: { positions: [1], indices: [9] } }, { type: 'box', params: { width: 20 } },
    ], wires: [{ from: {}, to: {} }] });
    expect(project.entities).toHaveLength(1);
    expect(warnings).toHaveLength(4);
  });
  it('refuses other files and newer versions', () => {
    expect(() => parseProjectFile('{oops')).toThrow(/damaged/);
    expect(() => openProject([])).toThrow(/not a HoloCAD/);
    expect(() => openProject({ schema: 99, entities: [] })).toThrow(/newer/);
  });
  it('stores, lists, renames, copies, recovers and deletes', async () => {
    const library = new ProjectLibrary();
    const project = template('blink');
    await library.keepRecovery(project);
    expect((await library.recovery())?.project.name).toBe('First LED circuit');
    await library.save(project);
    expect(await library.recovery()).toBeNull();
    await library.rename(project.id, 'My LED');
    await library.duplicate(project.id);
    expect((await library.list()).map((item) => item.name).sort()).toEqual(['My LED', 'My LED copy']);
    expect((await library.load(project.id)).project.wires).toHaveLength(3);
    await library.remove(project.id);
    expect(await library.list()).toHaveLength(1);
    await library.savePart('Bracket', project.entities.slice(0, 1));
    expect(await library.savedParts()).toHaveLength(1);
  });
});

describe('templates', () => {
  it('REDSENSE is wired without errors or warnings and makes no medical claim', () => {
    const project = template('redsense');
    expect(checkCircuit(project).filter((issue) => issue.severity !== 'info')).toEqual([]);
    expect(project.notes).toMatch(/not a medical device/);
  });
  it('NEUTRIX pipes really meet, and nothing floats below the floor', () => {
    const project = template('neutrix');
    const ends = project.entities.flatMap((entity) => portsOf(entity).map((port) => ({ id: entity.id, at: place(port.position, entity.position, entity.rotation) })));
    const joined = ends.filter((a) => ends.some((b) => b.id !== a.id && Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1], a.at[2] - b.at[2]) < 0.01));
    expect(joined.length).toBeGreaterThanOrEqual(24);
    for (const entity of project.entities) expect(worldBounds(entity, project).min.y, entity.name).toBeGreaterThan(-2);
  });
  it('the house has two rooms per floor and doors inside their walls', () => {
    const project = template('house');
    for (const floor of [0, 1]) expect(findRooms(project.entities.filter((e) => e.type === 'wall' && e.floor === floor))).toHaveLength(2);
    const door = project.entities.find((entity) => entity.name === 'Front door 1')!;
    expect(placementOf(door, project).position).toEqual([0, 1050, 3000]);
    expect(planSvg(project)).toContain('m²');
  });
  it('the LED circuit simulates to a sensible current', async () => {
    const project = template('blink');
    const result = await simulate(project);
    const led = project.entities.find((entity) => entity.type === 'led')!;
    expect(result.milliamps.get(led.id)).toBeGreaterThan(4);
    expect(result.milliamps.get(led.id)).toBeLessThan(6);
  }, 30000);
});

describe('exports', () => {
  it('writes an STL that opens again at the right size', async () => {
    const project = reduceAll(createProject(), [{ type: 'ADD', entity: { type: 'box', params: { width: 30, height: 20, depth: 10 } } }]);
    const geometry = new STLLoader().parse((await exportStl(project)).buffer);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    expect([max.x - min.x, max.y - min.y, max.z - min.z].map(Math.round)).toEqual([30, 10, 20]);
  });
  it('reports volume and mass', async () => {
    const project = reduceAll(createProject(), [{ type: 'ADD', entity: { type: 'box', material: 'steel' } }]);
    expect((await measurementReport(project, [])).split('\r\n')[1]).toContain('1000,Steel,7850');
  });
});
