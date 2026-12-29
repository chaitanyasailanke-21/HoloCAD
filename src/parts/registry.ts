import type { Params, ParamValue, WorkspaceId } from '../core/model';
import { linkKnowledge } from '../knowledge/records';
import { ARCHITECTURE } from './architecture';
import { ELECTRONICS } from './electronics';
import { INDUSTRIAL } from './industrial';
import { MACHINE } from './machine';
import { num } from './params';
import { checkOutline } from './outline';
import type { ParamDef, PartDef } from './types';

/** The result of joining, cutting or intersecting parts. Its mesh is stored in the project. */
const SOLID: PartDef = {
  type: 'solid', name: 'Combined part', workspaces: [], category: 'Shapes', keywords: [], material: 'aluminium',
  params: [num('scale', 'Scale', 1, 0.001, 1000)],
  simplification: 'Curves are made of small flat faces. This is a precise mesh, not an exact CAD surface.',
  build: () => [],
};

export const PARTS: readonly PartDef[] = [...MACHINE, ...INDUSTRIAL, ...ELECTRONICS, ...ARCHITECTURE, SOLID];
const byType = new Map(PARTS.map((part) => [part.type, part]));

export const partDef = (type: string): PartDef | undefined => byType.get(type);
linkKnowledge((type) => byType.get(type)?.knowledge);

/** Fills missing settings with defaults and converts text to the right kind. */
export function resolveParams(def: PartDef, given: Params): Params {
  const result: Record<string, ParamValue> = {};
  for (const param of def.params) {
    const value = given[param.key] ?? param.default;
    result[param.key] = typeof param.default === 'number' ? Number(value) : typeof param.default === 'boolean' ? value === true || value === 'true' : String(value);
    if (param.kind === 'count') result[param.key] = Math.round(Number(value));
  }
  return result;
}

function checkParam(param: ParamDef, value: ParamValue): string | null {
  if (param.kind === 'choice') return param.choices?.includes(String(value)) ? null : `${param.label} must be one of: ${param.choices?.join(', ')}.`;
  if (typeof value !== 'number') return null;
  if (!Number.isFinite(value)) return `${param.label} is not a number.`;
  if (param.min !== undefined && value < param.min) return `${param.label} cannot be smaller than ${param.min}.`;
  if (param.max !== undefined && value > param.max) return `${param.label} cannot be larger than ${param.max}.`;
  return null;
}

/** Rules between settings, such as a bore that must fit inside its part. */
function checkTogether(type: string, p: Params): string | null {
  const v = (key: string): number => Number(p[key]);
  if ('wall' in p && 'diameter' in p && v('wall') * 2 >= v('diameter')) return 'The wall is thicker than the part allows.';
  if (type === 'profile') return checkOutline(String(p.points));
  if (type === 'spring') {
    if (v('wire') * 2 >= v('diameter')) return 'The wire is too thick for this diameter.';
    if (v('turns') * v('wire') > v('height')) return 'The turns would overlap. Use fewer turns, thinner wire or more length.';
  }
  if (type === 'pulley' && v('bore') + 4 >= v('diameter')) return 'The bore is too large.';
  if (type === 'wheel' && v('bore') >= v('diameter') * 0.22) return 'The bore is too large.';
  if (type === 'gear' && v('bore') >= v('module') * (v('teeth') - 4)) return 'The bore is too large for this gear.';
  if (type === 'coupling' && Math.max(v('boreA'), v('boreB')) >= v('diameter')) return 'The bore is larger than the coupling.';
  if (type === 'coupling' && v('boreA') === v('boreB')) return null;
  if (type === 'torus' && v('section') >= v('diameter')) return 'The section is thicker than the ring.';
  if (type === 'led-ring' && v('inner') >= v('outer')) return 'The inner diameter must be smaller than the outer.';
  if (type === 'enclosure' && v('wall') * 3 >= Math.min(v('width'), v('height'), v('depth'))) return 'The walls are too thick for this size.';
  if (type === 'frame' && v('section') * 2 >= Math.min(v('width'), v('height'), v('depth'))) return 'The bars are too thick for this size.';
  if (type === 'beam' && v('thickness') * 2 >= Math.min(v('width'), v('height'))) return 'The section is thicker than the beam allows.';
  if (type === 'piston' && v('pin') * 2.2 >= v('diameter')) return 'The pin is too thick for this piston.';
  if (type === 'elbow' && v('radius') <= v('diameter') / 2) return 'The bend radius must be larger than half the pipe diameter.';
  if ('holes' in p && v('holes') > 0 && 'inset' in p && v('holeDiameter') / 2 >= v('inset')) return 'The holes would break through the edge. Increase the inset or use smaller holes.';
  if (type === 'chamber' && Math.max(v('inlet'), v('outlet')) >= v('diameter')) return 'The pipes are wider than the chamber.';
  return null;
}

export function validateParams(def: PartDef, params: Params): string | null {
  for (const param of def.params) {
    const problem = checkParam(param, params[param.key]);
    if (problem) return problem;
  }
  return checkTogether(def.type, params);
}

const normal = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Library search: every typed word must appear in the name, category or keywords. */
export function searchParts(query: string, workspace: WorkspaceId | null): PartDef[] {
  const words = normal(query).split(' ').filter(Boolean);
  return PARTS.filter((part) => {
    if (part.type === 'solid' || (workspace && !part.workspaces.includes(workspace))) return false;
    const text = normal(`${part.name} ${part.type} ${part.category} ${part.keywords.join(' ')}`);
    return words.every((word) => text.includes(word));
  });
}
