import * as THREE from 'three';
import { findEntity, type Params, type ParamValue, type Project } from '../core/model';
import { reduce } from '../core/operations';
import { formatLength } from '../core/units';
import { boundsOf, worldBounds } from '../geometry/entityGeometry';
import { choice, count, flag, len } from '../parts/params';
import type { ParamDef } from '../parts/types';
import { addBuilding, type BuildingPlan } from '../projects/templates';
import { Builder } from '../projects/builder';

/** A design suggestion. Nothing is added until the person approves it. */
export interface Proposal {
  readonly title: string;
  readonly fields: readonly ParamDef[];
  readonly values: Record<string, ParamValue>;
  /** Plain lines describing what would be created with the current values. */
  describe(values: Params): string[];
  build(project: Project, values: Params): Builder;
}

const start = (fields: readonly ParamDef[]): Record<string, ParamValue> => Object.fromEntries(fields.map((field) => [field.key, field.default]));

export function proposeBuilding(plan: Partial<BuildingPlan>, at: THREE.Vector3): Proposal {
  const fields = [
    count('storeys', 'Floors', plan.storeys ?? 1, 1, 20), len('width', 'Width', plan.width ?? 8000, 1500, 60000), len('depth', 'Depth', plan.depth ?? 6000, 1500, 60000),
    len('height', 'Room height', plan.height ?? 2700, 2000, 8000), choice('roof', 'Roof', ['flat', 'gable', 'none'], plan.roof ?? 'flat'), flag('divided', 'Dividing wall', plan.divided ?? (plan.width ?? 8000) > 5000),
  ];
  const read = (v: Params): BuildingPlan => ({ storeys: Number(v.storeys), width: Number(v.width), depth: Number(v.depth), height: Number(v.height), roof: v.roof as BuildingPlan['roof'], divided: v.divided === true });
  return {
    title: Number(plan.storeys ?? 1) > 1 ? `${plan.storeys}-floor building` : 'Building', fields, values: start(fields),
    describe: (v) => {
      const p = read(v);
      return [
        `${p.storeys} ${p.storeys === 1 ? 'floor' : 'floors'}, ${formatLength(p.width, 'm')} by ${formatLength(p.depth, 'm')}, with walls 200 mm thick.`,
        `${p.storeys * (p.divided && p.width > 4000 ? 2 : 1)} rooms, a front door and windows${p.storeys > 1 ? ', with stairs between floors' : ''}. ${p.roof === 'none' ? 'No roof.' : `A ${p.roof} roof.`}`,
        'Visual concept only. Not checked for structure or building rules.',
      ];
    },
    build: (project, v) => {
      const b = new Builder(project);
      addBuilding(b, read(v), [Math.round(at.x / 100) * 100, 0, Math.round(at.z / 100) * 100]);
      return b;
    },
  };
}

/** An L-shaped bracket sized to carry one part, placed right under it. */
export function proposeBracket(project: Project, id: string): Proposal {
  const target = findEntity(project, id)!;
  const size = boundsOf(target, project).getSize(new THREE.Vector3());
  const big = Math.max(size.x, size.z);
  const wall = Math.max(2, Math.min(8, Math.round(big / 15)));
  const fields = [
    len('width', 'Width', Math.ceil(size.x + 6), 8, 5000), len('depth', 'Shelf depth', Math.ceil(size.z + 6), 8, 5000), len('height', 'Back height', Math.max(20, Math.ceil(big * 0.7)), 8, 5000),
    len('thickness', 'Thickness', wall, 1, 50), count('holes', 'Screw holes', 2, 0, 4), len('holeDiameter', 'Hole diameter', big > 60 ? 4.5 : 3.4, 1, 30),
  ];
  return {
    title: `Bracket for ${target.name}`, fields, values: start(fields),
    describe: (v) => [
      `An L-shaped bracket ${v.width} mm wide, with a ${v.depth} mm shelf under ${target.name}.`,
      `${v.holes} screw holes of ${v.holeDiameter} mm in the upright plate. ABS plastic.`, 'Sized from the 3D model. Measure the real part before printing.',
    ],
    build: (base, v) => {
      const b = new Builder(base);
      const inset = Math.min(Number(v.height), Number(v.width)) / 4;
      const bracket = b.add('bracket', `Bracket for ${target.name}`, { ...v, inset: Math.max(inset, Number(v.holeDiameter)) }, [0, 0, 0], { material: 'abs' });
      const own = worldBounds(findEntity(b.project, bracket)!, b.project);
      const box = worldBounds(findEntity(b.project, id)!, b.project);
      const center = box.getCenter(new THREE.Vector3());
      // The shelf touches the underside of the part.
      const shelf = own.min.y + Number(v.thickness);
      b.run({ type: 'UPDATE', id: bracket, patch: { position: [center.x, box.min.y - shelf, center.z] } });
      return b;
    },
  };
}

/** A box with lid and standoffs around the chosen parts. */
export function proposeEnclosure(project: Project, ids: readonly string[]): Proposal {
  const box = new THREE.Box3();
  for (const id of ids) box.union(worldBounds(findEntity(project, id)!, project, new THREE.Box3()));
  const size = box.getSize(new THREE.Vector3());
  const wall = 2.5, gap = 6;
  const fields = [
    len('width', 'Outer width', Math.ceil(size.x + 2 * (wall + gap)), 15, 5000), len('depth', 'Outer depth', Math.ceil(size.z + 2 * (wall + gap)), 15, 5000), len('height', 'Outer height', Math.ceil(size.y + 2 * wall + gap + 5), 10, 5000),
    len('wall', 'Wall thickness', wall, 1, 20), flag('lid', 'Lid', true), len('cable', 'Cable hole', 10, 0, 100),
  ];
  return {
    title: 'Enclosure', fields, values: start(fields),
    describe: (v) => [`A box ${v.width} x ${v.depth} x ${v.height} mm around ${ids.length === 1 ? 'the part' : `${ids.length} parts`}, with ${v.wall} mm walls${v.lid ? ' and a lid' : ''}.`, 'It leaves 6 mm of space on each side. Measure the real parts before making it.'],
    build: (base, v) => {
      const b = new Builder(base);
      const center = box.getCenter(new THREE.Vector3());
      const id = b.add('enclosure', 'Enclosure', { ...v, opening: 0, lidGap: 25 });
      const own = worldBounds(findEntity(b.project, id)!, b.project);
      const bottom = box.min.y - Number(v.wall) - 5;
      // Parts lying on the ground are lifted into the box instead of the box sinking.
      const lift = Math.max(0, -bottom);
      if (lift > 0) for (const part of ids) {
        const entity = findEntity(b.project, part)!;
        if (!entity.locked && !entity.host) b.run({ type: 'UPDATE', id: part, patch: { position: [entity.position[0], entity.position[1] + lift, entity.position[2]] } });
      }
      b.run({ type: 'UPDATE', id, patch: { position: [center.x, bottom + lift - own.min.y, center.z] } });
      return b;
    },
  };
}

/** Whether a proposal can be built with these values, in words. */
export function checkProposal(project: Project, proposal: Proposal, values: Params): string | null {
  try {
    proposal.build(project, values).ops.reduce(reduce, project);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
