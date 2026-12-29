import { describe, expect, it } from 'vitest';
import { exportModel } from '../src/exporters/models';
import { worldBounds } from '../src/geometry/entityGeometry';
import { loadKernel, entitySolid } from '../src/geometry/kernel';
import { TEMPLATES } from '../src/projects/templates';

describe('every template exports as one closed solid', () => {
  for (const template of TEMPLATES) {
    it(template.name, async () => {
      const { note } = await exportModel(template.build(), 'stl');
      expect(note).toContain('reopened');
    });
  }
});

it('cuts real openings out of a wall', async () => {
  const project = TEMPLATES.find((template) => template.id === 'house')!.build();
  const wall = project.entities.find((entity) => entity.name.startsWith('Front wall'))!;
  const openings = project.entities.filter((entity) => entity.host === wall.id);
  const solid = entitySolid(await loadKernel(), wall, project);
  const box = worldBounds(wall, project);
  const full = (box.max.x - box.min.x) * (box.max.y - box.min.y) * (box.max.z - box.min.z);
  const cut = openings.reduce((sum, o) => sum + Number(o.params.width) * Number(o.params.height) * Number(wall.params.thickness), 0);
  expect(openings).toHaveLength(3);
  expect(solid.volume() / (full - cut)).toBeCloseTo(1, 3);
  solid.delete();
});
