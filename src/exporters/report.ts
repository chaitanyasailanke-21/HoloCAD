import * as THREE from 'three';
import { toCsv } from '../circuits/reports';
import type { Project } from '../core/model';
import { placementOf, worldBounds } from '../geometry/entityGeometry';
import { volumeOf } from '../geometry/kernel';
import { materialOf } from '../parts/materials';
import { partDef } from '../parts/registry';
import type { Measurement } from '../tools/measureTool';

/** Size, place, volume and estimated weight of every part, plus your own measurements. */
export async function measurementReport(project: Project, measurements: readonly Measurement[]): Promise<string> {
  const rows: (string | number)[][] = [['Part', 'Type', 'X mm', 'Y mm', 'Z mm', 'Size X mm', 'Size Y mm', 'Size Z mm', 'Volume cm3', 'Material', 'Estimated mass g']];
  const size = new THREE.Vector3();
  for (const entity of project.entities) {
    worldBounds(entity, project).getSize(size);
    const volume = await volumeOf(entity, project).catch(() => NaN);
    const material = materialOf(entity.material);
    // Mixed-material components have no meaningful single density.
    const mass = partDef(entity.type)?.pins || !Number.isFinite(volume) ? '' : Number(((volume * material.density) / 1e6).toFixed(1));
    rows.push([
      entity.name, entity.type, ...placementOf(entity, project).position.map((v) => Number(v.toFixed(2))), ...size.toArray().map((v) => Number(v.toFixed(2))),
      Number.isFinite(volume) ? Number((volume / 1000).toFixed(3)) : '', partDef(entity.type)?.pins ? '' : material.name, mass,
    ]);
  }
  rows.push([], ['Measurement', 'Distance mm', 'Across X', 'Across Y', 'Across Z']);
  measurements.forEach(({ from, to }, i) => rows.push([i + 1, ...[from.distanceTo(to), to.x - from.x, to.y - from.y, to.z - from.z].map((v) => Number(v.toFixed(2)))]));
  return toCsv(rows);
}
