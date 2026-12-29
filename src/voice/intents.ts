import { findEntity, type Entity, type ParamValue, type Params, type PinRef, type Project, type WorkspaceId } from '../core/model';
import { unitFactor } from '../core/units';
import { pinsOf } from '../geometry/entityGeometry';
import type { AlignEdge, AxisName } from '../geometry/transforms';
import { MATERIALS } from '../parts/materials';
import { partDef, PARTS } from '../parts/registry';
import type { PartDef } from '../parts/types';
import { VISUAL_MODES, type VisualMode } from '../visual';
import type { ViewName } from '../scene/viewport';
import { normalize } from './words';

/**
 * What the user wants, as plain data. Speech and typing can only ever become one of
 * these. Nothing a person says is run as code.
 */
export type Intent =
  | { readonly type: 'ADD_COMPONENT'; readonly part: string; readonly count: number; readonly params: Params; readonly material: string | null }
  | { readonly type: 'ADD_WALL'; readonly length: number; readonly height: number | null; readonly door: boolean; readonly window: boolean }
  | { readonly type: 'CREATE_BUILDING'; readonly storeys: number; readonly width: number; readonly depth: number; readonly roof: 'flat' | 'gable' | 'none' }
  | { readonly type: 'CREATE_BRACKET_FOR'; readonly target: string }
  | { readonly type: 'CREATE_ENCLOSURE_FOR'; readonly targets: readonly string[] }
  | { readonly type: 'OPEN_TEMPLATE'; readonly template: string }
  | { readonly type: 'CONNECT_COMPONENT_PINS'; readonly from: PinRef; readonly to: PinRef }
  | { readonly type: 'ATTACH_PORTS'; readonly part: string; readonly to: string }
  | { readonly type: 'MODIFY_DIMENSIONS'; readonly targets: readonly string[]; readonly params: Params }
  | { readonly type: 'ADD_HOLES'; readonly target: string; readonly count: number; readonly diameter: number | null }
  | { readonly type: 'ROTATE'; readonly targets: readonly string[]; readonly axis: AxisName; readonly degrees: number }
  | { readonly type: 'MOVE'; readonly targets: readonly string[]; readonly by: readonly [number, number, number] }
  | { readonly type: 'SCALE'; readonly targets: readonly string[]; readonly factor: number }
  | { readonly type: 'SET_MATERIAL'; readonly targets: readonly string[]; readonly material: string }
  | { readonly type: 'RENAME'; readonly target: string; readonly name: string }
  | { readonly type: 'DELETE'; readonly targets: readonly string[] }
  | { readonly type: 'DUPLICATE' | 'GROUP' | 'UNGROUP' | 'HIDE' | 'ISOLATE' | 'LOCK' | 'UNLOCK' | 'FOCUS'; readonly targets: readonly string[] }
  | { readonly type: 'MIRROR'; readonly targets: readonly string[]; readonly axis: AxisName }
  | { readonly type: 'PATTERN'; readonly targets: readonly string[]; readonly shape: 'line' | 'circle'; readonly count: number; readonly spacing: number | null }
  | { readonly type: 'ALIGN'; readonly axis: AxisName; readonly edge: AlignEdge }
  | { readonly type: 'BOOLEAN'; readonly kind: 'union' | 'difference' | 'intersection' }
  | { readonly type: 'SELECT'; readonly targets: readonly string[] }
  | { readonly type: 'SET_VIEW'; readonly view: ViewName }
  | { readonly type: 'SET_PROJECTION'; readonly orthographic: boolean }
  | { readonly type: 'SET_MODE'; readonly mode: VisualMode }
  | { readonly type: 'EXPLODE'; readonly amount: number }
  | { readonly type: 'SECTION'; readonly on: boolean }
  | { readonly type: 'SET_WORKSPACE'; readonly workspace: WorkspaceId }
  | { readonly type: 'SET_TOOL'; readonly tool: 'select' | 'wire' | 'measure' | 'wall' | 'sketch' }
  | { readonly type: 'EXPORT'; readonly format: string }
  | { readonly type: 'SHOW_PANEL'; readonly panel: string }
  | { readonly type: 'ASK'; readonly question: 'compatible' | 'can-power' | 'pins' | 'explain' | 'size' | 'check' | 'count'; readonly target: string | null; readonly other: string | null }
  | { readonly type: 'UNDO' | 'REDO' | 'SAVE' | 'NEW_PROJECT' | 'SHOW_ALL' | 'SELECT_ALL' | 'DESELECT' | 'SIMULATE' | 'HELP' | 'CONFIRM' | 'CANCEL' | 'ZOOM_IN' | 'ZOOM_OUT' };

export type Parsed =
  | { readonly kind: 'intents'; readonly intents: readonly Intent[] }
  /** One short question, asked when the sentence could mean two things. */
  | { readonly kind: 'clarify'; readonly question: string }
  | { readonly kind: 'unknown'; readonly heard: string };

export interface Context { readonly project: Project; readonly selection: ReadonlySet<string>; readonly recent?: string | null }

class Clarify extends Error {}
const ask = (question: string): never => { throw new Clarify(question); };

const tokens = (text: string): string[] => text.split(/[^a-z0-9.+]+/).filter(Boolean).map((word) => (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word));

/** "max30102" and "max 30102" are the same words, but "M8" stays whole. */
const split = (text: string): string[] => tokens(text.replace(/(?<=[a-z])(?<!\bm)(?=\d)/g, ' '));

/** Every way to name a library part, longest first. */
const ALIASES: { words: string[]; part: PartDef }[] = PARTS.filter((part) => part.type !== 'solid')
  .flatMap((part) => [part.name, part.type, ...part.keywords].map((alias) => ({ words: split(alias.toLowerCase()), part })))
  .filter((alias) => alias.words.length > 0 && !(alias.words.length === 1 && ['machine', 'round', 'custom', 'support', 'capacitor '].includes(alias.words[0]) && alias.part.type !== 'support'))
  .sort((a, b) => b.words.length - a.words.length || b.words.join('').length - a.words.join('').length);
/** Words shared by several parts mean the everyday one first. */
const PREFERRED: Record<string, string> = { motor: 'motor', plate: 'plate', case: 'enclosure', frame: 'frame', light: 'led', led: 'led', roof: 'flat-roof', sensor: '', bracket: 'bracket', gear: 'gear', pipe: 'pipe', switch: 'switch', connector: 'connector', cap: 'capacitor', support: 'support', display: 'oled', floor: 'floor', box: 'box', ring: 'torus', furniture: 'table' };

interface Found { part: PartDef; start: number; end: number }

/** Finds part names in a sentence, reading left to right and preferring longer names. */
export function findParts(text: string, workspace: WorkspaceId): Found[] {
  const words = split(text);
  const found: Found[] = [];
  for (let i = 0; i < words.length;) {
    let hits = ALIASES.filter((alias) => alias.words.every((word, k) => words[i + k] === word));
    hits = hits.filter((hit) => hit.words.length === hits[0].words.length);
    const phrase = hits[0]?.words.join(' ');
    const best = hits.find((hit) => hit.part.type === PREFERRED[phrase]) ?? hits.find((hit) => hit.part.workspaces.includes(workspace)) ?? hits[0];
    if (best) {
      found.push({ part: best.part, start: i, end: i + best.words.length });
      i += best.words.length;
    } else i++;
  }
  return found;
}

const LENGTH = String.raw`(\d*\.?\d+)\s*(mm|cm|m|inches|ft)?`;
const mm = (value: string, unit: string | undefined, project: Project): number => Number(value) * (unitFactor(unit ?? project.units) ?? 1);

const DIMENSIONS: readonly [RegExp, readonly string[]][] = [
  [/hole diameter|holes? size/, ['holeDiameter']], [/tall|height|high/, ['height', 'rise', 'length']], [/wide|width/, ['width', 'diameter', 'outer']], [/long|length/, ['length', 'run', 'depth', 'width', 'height']],
  [/deep|depth/, ['depth', 'width', 'thickness']], [/thick|thickness/, ['thickness', 'wall', 'section']], [/diameter|across/, ['diameter', 'outer', 'holeDiameter']], [/radius/, ['diameter', 'outer']], [/bore/, ['bore']],
];
const NAMES = 'hole diameter|tall|height|high|wide|width|long|length|deep|depth|thickness|thick|diameter|across|radius|bore';

/** Reads sizes and other settings that this part understands. */
function readParams(text: string, def: PartDef, project: Project): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  const has = (key: string): boolean => def.params.some((param) => param.key === key);
  const put = (name: string, value: number): void => {
    const keys = DIMENSIONS.find(([pattern]) => pattern.test(name))?.[1] ?? [];
    const key = keys.find((item) => has(item) && !(item in out));
    if (key) out[key] = name === 'radius' ? value * 2 : value;
  };
  // "100 by 60 by 5 mm"
  const box = new RegExp(String.raw`(\d*\.?\d+)\s*(mm|cm|m|inches|ft)?\s*(?:by|x)\s*(\d*\.?\d+)\s*(mm|cm|m|inches|ft)?(?:\s*(?:by|x)\s*(\d*\.?\d+)\s*(mm|cm|m|inches|ft)?)?`).exec(text);
  if (box) {
    const unit = box[6] ?? box[4] ?? box[2];
    const keys = ['width', 'depth', 'thickness'].every(has) ? ['width', 'depth', 'thickness'] : has('width') && has('height') ? ['width', 'height', 'depth'] : has('diameter') ? ['diameter', has('height') ? 'height' : 'length'] : [];
    [box[1], box[3], box[5]].forEach((value, i) => value && keys[i] && has(keys[i]) && (out[keys[i]] = mm(value, unit, project)));
  }
  const rest = box ? text.replace(box[0], ' ') : text;
  const spoken = new RegExp(String.raw`${LENGTH}\s*(?:in )?(${NAMES})\b|\b(${NAMES})\s*(?:of|to|is|=)?\s*${LENGTH}`, 'g');
  for (const m of rest.matchAll(spoken)) m[1] ? put(m[3], mm(m[1], m[2], project)) : put(m[4], mm(m[5], m[6], project));

  const size = /\bm\s?(3|4|5|6|8|10|12|16|20)\b/.exec(rest.replace(/\d+ m\b/g, ''));
  if (size && has('size')) out.size = `M${size[1]}`;
  if (has('ohms')) {
    const r = /(\d*\.?\d+)\s*(k|kilo|m|mega)?\s*(?:ohms?|resist)|(\d*\.?\d+)\s*k\b/.exec(text);
    if (r) out.ohms = r[3] ? Number(r[3]) * 1000 : Number(r[1]) * (r[2]?.startsWith('k') ? 1e3 : r[2] ? 1e6 : 1);
  }
  if (has('uf')) {
    const c = /(\d*\.?\d+)\s*(u|micro|n|nano|p|pico)\s*f/.exec(text);
    if (c) out.uf = Number(c[1]) * (c[2][0] === 'u' || c[2][0] === 'm' ? 1 : c[2][0] === 'n' ? 1e-3 : 1e-6);
  }
  if (has('teeth')) {
    const t = /(\d+)\s*(?:tooth|teeth)/.exec(text);
    if (t) out.teeth = Number(t[1]);
    const m = /module\s*(?:of\s*)?(\d*\.?\d+)/.exec(text);
    if (m) out.module = Number(m[1]);
  }
  if (has('holes')) {
    const h = /(\d+)\s*(?:\w+\s)?holes?/.exec(text);
    if (h) out.holes = Number(h[1]);
  }
  if (def.type === 'battery' && /9\s*v/.test(text)) out.variant = '9 V block';
  if (def.type === 'motor') { const f = /nema\s*(14|17|23)/.exec(text); if (f) out.size = `NEMA ${f[1]}`; }
  if (def.type === 'bearing') { const n = /\b(608|6[02]0[0-5])\b/.exec(text); if (n) out.size = n[1]; }
  for (const param of def.params) {
    if (param.kind !== 'choice' || param.key in out || param.key === 'size') continue;
    const hit = param.choices?.find((value) => {
      const [word] = tokens(value.toLowerCase());
      return word.length > 2 && word !== 'open' && tokens(text).includes(word);
    });
    if (hit) out[param.key] = hit;
  }
  return out;
}

const materialIn = (text: string): string | null => {
  const plain = text.replace(/aluminum/g, 'aluminium');
  const hit = [...MATERIALS].sort((a, b) => b.name.length - a.name.length).find((item) => new RegExp(String.raw`\b(${item.name.toLowerCase()}|${item.id.replace('-', ' ')}|${item.name.toLowerCase().split(' ')[0]})\b`).test(plain));
  return hit?.id ?? null;
};

const PRONOUN = /\b(this|it|that|these|those|them|selected|selection|the object|the part|the assembly)\b/;

/** Parts in the project that a phrase refers to. */
function resolve(text: string, ctx: Context, many = true): string[] {
  const { project, selection } = ctx;
  const words = tokens(text);
  const clean = (name: string): string => tokens(name.toLowerCase()).join(' ');
  const phrase = ` ${words.join(' ')} `;
  // "Cylinder" is not a proper name while several cylinders exist.
  const generic = (entity: Entity): boolean => clean(entity.name) === clean(partDef(entity.type)?.name ?? '') && project.entities.some((other) => other !== entity && other.type === entity.type);
  const named = project.entities.filter((entity) => phrase.includes(` ${clean(entity.name)} `) && !generic(entity));
  if (named.length) {
    const longest = Math.max(...named.map((entity) => entity.name.length));
    const exact = named.filter((entity) => entity.name.length === longest || / \d+$/.test(entity.name));
    return (many ? exact : exact.slice(0, 1)).map((entity) => entity.id);
  }
  const types = findParts(text, project.workspace).map((item) => item.part.type);
  if (types.length) {
    const found = project.entities.filter((entity) => types.includes(entity.type));
    const chosen = found.filter((entity) => selection.has(entity.id));
    if (chosen.length) return chosen.map((entity) => entity.id);
    if (found.length === 1 || (many && /\ball\b|\bevery\b/.test(text))) return found.map((entity) => entity.id);
    if (found.length > 1) ask(`There are ${found.length} of those: ${found.slice(0, 4).map((entity) => entity.name).join(', ')}. Which one?`);
    if (!PRONOUN.test(text) || !selection.size) ask(`There is no ${partDef(types[0])?.name ?? 'part like that'} in the project yet. Add it first?`);
  }
  if (selection.size) return [...selection];
  if (PRONOUN.test(text) && ctx.recent && findEntity(project, ctx.recent)) return [ctx.recent];
  return ask('Which part? Select it, or say its name.');
}

const PIN_WORDS: readonly [RegExp, readonly string[]][] = [
  [/\banode\b|\blong(er)? leg\b/, ['A']], [/\bcathode\b|\bshort(er)? leg\b/, ['K']], [/\bgate\b/, ['G']], [/\bdrain\b/, ['D']], [/\bsource\b/, ['S']], [/\bbase\b/, ['B']],
  [/\bcollector\b/, ['C']], [/\bemitter\b/, ['E']], [/\bground\b|\bgnd\b/, ['GND', '-', 'IN-', 'V-']], [/\b3\.3 ?v(olts?)?\b|\b3v3\b/, ['3V3', '3Vo']], [/\b5 ?v(olts?)?\b/, ['5V']],
  [/\bpositive\b|\bplus\b/, ['+', 'V+', 'IN+']], [/\bnegative\b|\bminus\b/, ['-', 'IN-']], [/\btrig(ger)?\b/, ['TRIG']], [/\becho\b/, ['ECHO']], [/\bclock\b|\bscl\b/, ['SCL', 'IO22']], [/\bsda\b/, ['SDA', 'IO21']],
  [/\bdata\b/, ['SDA', 'DATA', 'DQ', 'DIN']], [/\bsignal\b/, ['SIG', 'OUT', 'IN']], [/\b(first|one) (leg|pin|side|end)\b/, ['1']], [/\b(second|other) (leg|pin|side|end)\b/, ['2']],
  [/\bpower\b|\bvcc\b|\bvin\b|\bsupply\b/, ['VCC', 'VIN', '5V', 'V+', 'VDD', 'IN+', 'IN']],
];

function readPin(text: string, ctx: Context, fallback: string | null): PinRef {
  let id: string | null = null;
  // GPIO numbers must not be mistaken for a part name.
  const number = /\b(?:gpio|io|pin|digital|d)\s*(\d+)\b/.exec(text);
  const rest = number ? text.replace(number[0], ' ') : text;
  const parts = findParts(rest.replace(/\b(base|power|supply|ground|gnd|gate|source|drain|plus)\b/g, ' '), ctx.project.workspace);
  const named = ctx.project.entities.some((entity) => ` ${tokens(rest).join(' ')} `.includes(` ${tokens(entity.name.toLowerCase()).join(' ')} `));
  if (parts.length || named) [id] = resolve(rest, ctx, false);
  else {
    const boards = ctx.project.entities.filter((entity) => partDef(entity.type)?.category === 'Boards' && entity.type !== 'breadboard');
    if (number || !fallback) {
      if (boards.length > 1) ask(`Which board: ${boards.map((entity) => entity.name).join(' or ')}?`);
      id = boards[0]?.id ?? fallback;
    } else id = fallback;
  }
  const entity: Entity | undefined = id ? findEntity(ctx.project, id) : undefined;
  if (!entity) return ask('Which part is that pin on?');
  const pins = pinsOf(entity).map((pin) => pin.name);
  if (!pins.length) ask(`${entity.name} has no electrical pins.`);
  if (number) {
    const hit = [`IO${number[1]}`, `GPIO${number[1]}`, `D${number[1]}`, number[1]].find((name) => pins.includes(name));
    return hit ? { entity: entity.id, pin: hit } : ask(`${entity.name} has no pin ${number[1]}.`);
  }
  const literal = pins.find((name) => tokens(rest).includes(name.toLowerCase()) && name.length > 1);
  if (literal) return { entity: entity.id, pin: literal };
  for (const [pattern, names] of PIN_WORDS) {
    if (!pattern.test(rest)) continue;
    const hit = names.find((name) => pins.includes(name));
    if (hit) return { entity: entity.id, pin: hit };
  }
  if (partDef(entity.type)?.params.length && pins.length === 2) {
    const free = pins.find((name) => !ctx.project.wires.some((w) => [w.from, w.to].some((ref) => ref.entity === entity.id && ref.pin === name)));
    if (free) return { entity: entity.id, pin: free };
  }
  return ask(`Which pin of ${entity.name}? For example ${pins.slice(0, 4).join(', ')}.`);
}

const axisIn = (text: string, fallback: AxisName): AxisName => {
  const named = /\b([xyz])\b(?: axis)?/.exec(text)?.[1];
  if (named) return named as AxisName;
  if (/vertical|upright|sideways/.test(text)) return 'y';
  return fallback;
};
const one = (type: Intent['type'] & ('UNDO' | 'REDO' | 'SAVE' | 'NEW_PROJECT' | 'SHOW_ALL' | 'SELECT_ALL' | 'DESELECT' | 'SIMULATE' | 'HELP' | 'CONFIRM' | 'CANCEL' | 'ZOOM_IN' | 'ZOOM_OUT')): Intent[] => [{ type }];

const PANELS: readonly [RegExp, string][] = [
  [/schematic|circuit diagram|wiring diagram/, 'schematic'], [/bill of materials|\bbom\b|parts list|component list/, 'bom'], [/pin (table|map|list)/, 'pins'], [/floor plan|2d plan/, 'plan'],
  [/project (library|list)|my projects/, 'projects'], [/setting/, 'settings'], [/history|timeline/, 'history'], [/checks?|problems|warnings/, 'checks'], [/notes/, 'notes'], [/library|parts/, 'library'], [/propert/, 'properties'],
];

/** One simple sentence to intents. */
function parseClause(text: string, ctx: Context): Intent[] | null {
  const { project } = ctx;
  if (/^(yes|yep|yeah|confirm|do it|create it|go ahead|approve|sure)\b/.test(text)) return one('CONFIRM');
  if (/^(no|nope|cancel|never mind|nevermind|stop)\b/.test(text)) return one('CANCEL');
  if (/^(help|what can (i|you) (say|do))\b/.test(text)) return one('HELP');
  if (/^(undo|go back|revert)\b/.test(text)) return one('UNDO');
  if (/^redo\b/.test(text)) return one('REDO');
  if (/^save\b/.test(text) && !/as\b/.test(text)) return one('SAVE');
  if (/^(start|create|make|open)? ?(a )?new project/.test(text)) return one('NEW_PROJECT');
  if (/\b(simulate|run (the )?simulation)\b/.test(text)) return one('SIMULATE');
  if (/^zoom in|^closer/.test(text)) return one('ZOOM_IN');
  if (/^zoom out|^further|^farther/.test(text)) return one('ZOOM_OUT');
  if (/^(deselect|select nothing|clear (the )?selection)/.test(text)) return one('DESELECT');
  if (/^select (everything|all)$/.test(text)) return one('SELECT_ALL');
  if (/^(show|unhide) (everything|all)( parts)?$/.test(text)) return one('SHOW_ALL');

  // Questions
  if (/^(what|which).*(connect|work with|compatible|go with)|^what else/.test(text)) return [{ type: 'ASK', question: 'compatible', target: soft(text, ctx), other: null }];
  if (/^(can|could|will|does|is it safe).*\bpower\b/.test(text)) {
    const [a, b] = text.split(/\b(?:from|with|using|by)\b/);
    return [{ type: 'ASK', question: 'can-power', target: soft(a, ctx), other: b ? soft(b.replace(/\bthis board\b|\bmy board\b/, 'board'), ctx, true) : null }];
  }
  if (/^(which|what|where|show).*\bpins?\b/.test(text) && !/pin (table|map|list)/.test(text)) return [{ type: 'ASK', question: 'pins', target: soft(text, ctx), other: null }];
  if (/^(how (big|large|tall|wide|long)|what size|what are the dimensions)/.test(text)) return [{ type: 'ASK', question: 'size', target: soft(text, ctx), other: null }];
  if (/^how many/.test(text)) return [{ type: 'ASK', question: 'count', target: null, other: null }];
  if (/^(check|validate|is (this|my) circuit|what is wrong|what's wrong|are there (any )?(problems|errors))/.test(text)) return [{ type: 'ASK', question: 'check', target: null, other: null }];
  if (/^(what is|what's|what does|explain|tell me about|describe)/.test(text)) return [{ type: 'ASK', question: 'explain', target: soft(text, ctx) ?? findParts(text, project.workspace)[0]?.part.type ?? null, other: null }];

  // Views and looks
  if (/\b(explode|exploded)\b/.test(text)) { const p = /(\d+)\s*(%|percent)/.exec(text); return [{ type: 'EXPLODE', amount: /\b(un|stop|off|close)/.test(text) ? 0 : p ? Number(p[1]) / 100 : 0.6 }]; }
  if (/^(assemble|collapse)\b/.test(text)) return [{ type: 'EXPLODE', amount: 0 }];
  if (/\b(section|cross section|cut view|cutaway)\b/.test(text) && !/beam/.test(text)) return [{ type: 'SECTION', on: !/\b(off|hide|stop|remove|close)\b/.test(text) }];
  const workspace = /\b(machine|mechanical|electronics?|architecture|building) (workspace|mode)\b/.exec(text)?.[1] ?? (/^(switch|go|change) to (the )?(machine|mechanical|electronics?|architecture)/.exec(text)?.[3]);
  if (workspace) return [{ type: 'SET_WORKSPACE', workspace: workspace.startsWith('e') ? 'electronics' : workspace.startsWith('m') ? 'machine' : 'architecture' }];
  const mode = VISUAL_MODES.find((item) => new RegExp(String.raw`\b${item === 'xray' ? 'x ?ray' : item === 'wireframe' ? 'wire ?frame' : item}\b`).test(text));
  if (mode && /\b(mode|view|show|switch|make everything|use|turn on|look)\b|^\w+( \w+)?$/.test(text)) return [{ type: 'SET_MODE', mode }];
  const view = /\b(front|back|left|right|top|bottom|home|reset|side)\b(?: side)? ?(?:view)?/.exec(text)?.[1];
  if (view && (/\bview\b/.test(text) || /^(look|see) /.test(text) || /^(front|back|left|right|top|bottom|home)$/.test(text))) return [{ type: 'SET_VIEW', view: (view === 'reset' ? 'home' : view === 'side' ? 'right' : view) as ViewName }];
  if (/\b(orthographic|perspective)\b/.test(text)) return [{ type: 'SET_PROJECTION', orthographic: /orthographic/.test(text) }];
  if (/^export\b|^save as\b|^download\b/.test(text)) {
    const format = /\b(glb|gltf|stl|obj|ply|json|bom|bill of materials|pin map|netlist|kicad|spice|schematic|plan|measurement|report|connections?)\b/.exec(text)?.[1];
    return [{ type: 'EXPORT', format: format ?? '' }];
  }
  if (/^(measure|start measuring)\b/.test(text)) return [{ type: 'SET_TOOL', tool: 'measure' }];
  if (/^(draw|sketch) (a )?(wall|walls)\b/.test(text)) return [{ type: 'SET_TOOL', tool: 'wall' }];
  if (/^(sketch|draw) (a )?(shape|outline|profile)?$/.test(text)) return [{ type: 'SET_TOOL', tool: 'sketch' }];
  if (/^(start )?wiring( mode| tool)?$/.test(text)) return [{ type: 'SET_TOOL', tool: 'wire' }];
  if (/^(open|show|display|close|hide)\b/.test(text)) {
    const panel = PANELS.find(([pattern]) => pattern.test(text));
    if (panel && !(/^hide/.test(text))) return [{ type: 'SHOW_PANEL', panel: panel[1] }];
  }

  const template = [['redsense', /red ?sense/], ['neutrix', /neutr[iy]x|new tricks/], ['gears', /gear (drive|example)/], ['blink', /(first|example) (led )?circuit/]].find(([, pattern]) => (pattern as RegExp).test(text));
  if (template) return [{ type: 'OPEN_TEMPLATE', template: template[0] as string }];

  // Changes to parts
  if (/^(connect|wire|join|link|attach|hook up)\b/.test(text)) return connect(text, ctx);
  if (/^(delete|remove|erase|trash|get rid of)\b/.test(text)) return [{ type: 'DELETE', targets: resolve(text, ctx) }];
  if (/^(duplicate|copy|clone)\b/.test(text)) return [{ type: 'DUPLICATE', targets: resolve(text, ctx) }];
  if (/^mirror\b|^flip\b/.test(text)) return [{ type: 'MIRROR', targets: resolve(text, ctx), axis: axisIn(text, 'x') }];
  if (/^ungroup\b/.test(text)) return [{ type: 'UNGROUP', targets: resolve(text, ctx) }];
  if (/^group\b/.test(text)) return [{ type: 'GROUP', targets: resolve(text, ctx) }];
  if (/^unlock\b/.test(text)) return [{ type: 'UNLOCK', targets: resolve(text, ctx) }];
  if (/^lock\b/.test(text)) return [{ type: 'LOCK', targets: resolve(text, ctx) }];
  if (/^hide\b/.test(text)) return [{ type: 'HIDE', targets: resolve(text, ctx) }];
  if (/^isolate\b|^show only\b/.test(text)) return [{ type: 'ISOLATE', targets: resolve(text, ctx) }];
  if (/^(focus|zoom to|zoom on|go to|find|show me)\b/.test(text)) return [{ type: 'FOCUS', targets: resolve(text, ctx) }];
  if (/^(select|pick|choose|highlight)\b/.test(text)) return [{ type: 'SELECT', targets: resolve(text, ctx) }];
  if (/^align\b/.test(text)) return [{ type: 'ALIGN', axis: axisIn(text, /\b(top|bottom)\b/.test(text) ? 'y' : 'x'), edge: /\b(left|bottom)\b/.test(text) ? 'min' : /\b(right|top)\b/.test(text) ? 'max' : 'center' }];
  if (/^(combine|merge|unite|union|fuse)\b/.test(text)) return [{ type: 'BOOLEAN', kind: 'union' }];
  if (/^(subtract|cut|difference)\b/.test(text) && !/hole/.test(text)) return [{ type: 'BOOLEAN', kind: 'difference' }];
  if (/^(intersect|intersection)\b/.test(text)) return [{ type: 'BOOLEAN', kind: 'intersection' }];
  const rename = /^(?:rename|call) (.+?) (?:to|as) (.+)$/.exec(text) ?? /^(?:rename|call) (this|it) (.+)$/.exec(text);
  if (rename) return [{ type: 'RENAME', target: resolve(rename[1], ctx, false)[0], name: rename[2].replace(/^\w/, (c) => c.toUpperCase()) }];
  if (/^(rotate|turn|spin|tilt)\b/.test(text)) {
    const d = /(-?\d*\.?\d+)\s*(?:degrees)?/.exec(text.replace(/\bright angle\b/, '90 degrees'));
    const back = /\b(counter|anti) ?clockwise\b|\bleft\b/.test(text) ? 1 : /\bclockwise\b|\bright\b/.test(text) ? -1 : 1;
    if (!d && !/upside down|around/.test(text)) ask('By how many degrees?');
    return [{ type: 'ROTATE', targets: resolve(text.replace(/\b[xyz]\b|axis/g, ' '), ctx), axis: axisIn(text, /upside down|tilt/.test(text) ? 'x' : 'y'), degrees: (d ? Number(d[1]) : 180) * back }];
  }
  const count = /(\d+)/.exec(text);
  if (/\b(pattern|array)\b|^repeat\b/.test(text)) {
    const gap = new RegExp(String.raw`${LENGTH} (?:apart|spacing)|(?:every|spacing of) ${LENGTH}`).exec(text);
    return [{ type: 'PATTERN', targets: resolve(text.replace(/\bring\b/, ' '), ctx), shape: /circ|ring|round/.test(text) ? 'circle' : 'line', count: Math.min(100, Math.max(2, Number(count?.[1] ?? 4))), spacing: gap ? mm(gap[1] ?? gap[3], gap[2] ?? gap[4], project) : null }];
  }
  if (/^(move|shift|slide|raise|lift|lower|drop|push|pull|nudge)\b/.test(text)) {
    const amount = new RegExp(LENGTH).exec(text);
    if (!amount) ask('How far? For example, "move it 20 millimetres right".');
    const d = mm(amount![1], amount![2], project);
    const way: [RegExp, [number, number, number]][] = [[/\bup|raise|lift\b/, [0, d, 0]], [/\bdown|lower|drop\b/, [0, -d, 0]], [/\bleft\b/, [-d, 0, 0]], [/\bright\b/, [d, 0, 0]], [/\bback|away|push\b/, [0, 0, -d]], [/\bforward|closer|toward|pull\b/, [0, 0, d]]];
    const by = way.find(([pattern]) => pattern.test(text))?.[1] ?? ask('Which way: left, right, up, down, forward or back?');
    return [{ type: 'MOVE', targets: resolve(text, ctx), by }];
  }
  if (/\bholes?\b/.test(text) && /^(add|create|make|drill|put|cut|punch)\b/.test(text) && !findParts(text.split(/\bholes?\b/)[0], project.workspace).length) {
    const size = new RegExp(String.raw`${LENGTH}\s*(?:diameter |wide )?holes?|(?:diameter|size)(?: of)? ${LENGTH}|holes? of ${LENGTH}`).exec(text.replace(/^(\w+ )\d+ (?=\d)/, '$1'));
    const thread = /\bm\s?(3|4|5|6|8|10|12)\b/.exec(text);
    const quantity = /(\d+)\s+(?!mm|cm|m\b|inches)(?:\w+ )*?holes?/.exec(text.replace(/\d+ (mm|cm|m|inches)\b/g, ''));
    const explicit = size && (size[2] || size[3] || size[5]) ? mm(size[1] ?? size[3] ?? size[5], size[2] ?? size[4] ?? size[6], project) : null;
    return [{ type: 'ADD_HOLES', target: resolve(text, ctx, false)[0], count: Number(quantity?.[1] ?? 1), diameter: thread ? { 3: 3.4, 4: 4.5, 5: 5.5, 6: 6.6, 8: 9, 10: 11, 12: 13.5 }[thread[1]] ?? null : explicit }];
  }
  const material = materialIn(text);
  if (material && /^(make|set|change|use)\b/.test(text) && (PRONOUN.test(text) || /\bmaterial\b|\bout of\b/.test(text))) return [{ type: 'SET_MATERIAL', targets: resolve(text, ctx), material }];
  const factor = /\b(twice|double)\b/.test(text) ? 2 : /\bhalf\b/.test(text) ? 0.5 : /\b(triple|three times|3 times)\b/.test(text) ? 3 : /(\d+)\s*(?:%|percent) (bigger|larger|smaller)/.exec(text);
  if (factor && /\b(size|big|large|bigger|larger|small|smaller|double|triple|half)\b/.test(text) && !new RegExp(`\\b(${NAMES})\\b`).test(text)) {
    const value = typeof factor === 'number' ? factor : 1 + (Number(factor[1]) / 100) * (factor[2] === 'smaller' ? -1 : 1);
    return [{ type: 'SCALE', targets: resolve(text, ctx), factor: value }];
  }
  if (/^(make|scale|resize) (it|this|them|the \w+) (bigger|larger|smaller)$/.test(text)) return [{ type: 'SCALE', targets: resolve(text, ctx), factor: /smaller/.test(text) ? 0.8 : 1.25 }];

  // "Make this cylinder 50 mm tall", "Set the width to 30"
  if (/^(make|set|change|resize|increase|decrease|extrude|adjust)\b/.test(text) && (PRONOUN.test(text) || /^(set|change|resize|extrude|adjust)\b/.test(text) || (/\bthe\b/.test(text) && /\b(tall|wide|long|thick|deep|high)\b/.test(text)))) {
    const targets = resolve(text, ctx);
    const def = partDef(findEntity(project, targets[0])!.type)!;
    const spoken = /^extrude\b/.test(text) && !/height|tall/.test(text) ? `${text} height` : text;
    const params = readParams(spoken, def, project);
    if (Object.keys(params).length) return [{ type: 'MODIFY_DIMENSIONS', targets, params }];
    return ask(def.fixedSize ? `${def.name} has a fixed real size. You can change its other settings in the Properties panel.` : `Which size should change? ${def.name} has ${def.params.map((param) => param.label.toLowerCase()).slice(0, 5).join(', ')}.`);
  }
  return create(text, ctx, material);
}

/** Like resolve, but returns null instead of asking. */
function soft(text: string, ctx: Context, board = false): string | null {
  if (board && /\bboard\b/.test(text)) {
    const boards = ctx.project.entities.filter((entity) => partDef(entity.type)?.category === 'Boards' && entity.type !== 'breadboard');
    if (boards.length === 1) return boards[0].id;
  }
  try {
    return resolve(text, ctx, false)[0] ?? null;
  } catch {
    return findParts(text, ctx.project.workspace)[0]?.part.type ?? null;
  }
}

function connect(text: string, ctx: Context): Intent[] {
  const body = text.replace(/^(connect|wire|join|link|attach|hook up)( up)?\b/, '');
  const sides = body.split(/\b(?:to|with|and|into)\b/).map((side) => side.trim()).filter(Boolean);
  if (sides.length < 2) return ask('Connect it to what? For example, "connect the LED anode to GPIO 5".');
  const pipes = /\b(pipe|valve|pump|tank|elbow|flange|filter|chamber|tee|fan)\b/;
  if (pipes.test(sides[0]) && pipes.test(sides[1])) return [{ type: 'ATTACH_PORTS', part: resolve(sides[0], ctx, false)[0], to: resolve(sides[1], ctx, false)[0] }];
  const selected = ctx.selection.size === 1 ? [...ctx.selection][0] : null;
  const from = readPin(sides[0], ctx, selected);
  const to = readPin(sides[1], ctx, null);
  return [{ type: 'CONNECT_COMPONENT_PINS', from, to }];
}

function create(text: string, ctx: Context, material: string | null): Intent[] | null {
  if (!/^(add|create|make|place|insert|build|put|give me|draw|new|bring|design|generate|an?|\d+)\b/.test(text)) return null;
  const { project } = ctx;
  const length = (pattern: string): number | null => {
    const m = new RegExp(String.raw`${LENGTH}\s*${pattern}`).exec(text);
    return m ? mm(m[1], m[2], project) : null;
  };
  const storeys = /(\d+) ?(?:floors?|stor(?:e?y|eys|ies)|levels?)\b/.exec(text);
  if (/\b(building|house|home|office)\b/.test(text)) {
    const size = /(\d*\.?\d+)\s*(mm|cm|m|ft)?\s*(?:by|x)\s*(\d*\.?\d+)\s*(mm|cm|m|ft)/.exec(text);
    return [{
      type: 'CREATE_BUILDING', storeys: Math.min(20, Math.max(1, Number(storeys?.[1] ?? 1))), width: size ? mm(size[1], size[4], project) : 8000, depth: size ? mm(size[3], size[4], project) : 6000,
      roof: /gable|pitched|sloped/.test(text) ? 'gable' : /no roof|without (a )?roof/.test(text) ? 'none' : 'flat',
    }];
  }
  if (/\broom\b/.test(text)) {
    const size = /(\d*\.?\d+)\s*(mm|cm|m|ft)?\s*(?:by|x)\s*(\d*\.?\d+)\s*(mm|cm|m|ft)/.exec(text);
    return [{ type: 'CREATE_BUILDING', storeys: 1, width: size ? mm(size[1], size[4], project) : 4000, depth: size ? mm(size[3], size[4], project) : 3500, roof: 'none' }];
  }
  if (/\bwall\b/.test(text) && !/thick/.test(text.split('wall')[0])) {
    return [{ type: 'ADD_WALL', length: length('(?:long|wide|wall|length)') ?? 4000, height: length('(?:high|tall)'), door: /\bdoor/.test(text), window: /\bwindow/.test(text) }];
  }
  if (/\b(bracket|mount|holder)\b.*\bfor\b/.test(text)) {
    return [{ type: 'CREATE_BRACKET_FOR', target: resolve(text.split(/\bfor\b/)[1], ctx, false)[0] }];
  }
  if (/\b(enclosure|case|housing)\b.*\b(for|around)\b.*\b(electronics|circuit|components|boards)\b/.test(text)) {
    const boards = project.entities.filter((entity) => !entity.hidden && pinsOf(entity).length).map((entity) => entity.id);
    if (boards.length) return [{ type: 'CREATE_ENCLOSURE_FOR', targets: boards }];
  }
  if (/\b(enclosure|case|housing)\b.*\b(for|around)\b/.test(text)) return [{ type: 'CREATE_ENCLOSURE_FOR', targets: resolve(text.split(/\b(?:for|around)\b/)[1], ctx) }];
  const found = findParts(text, project.workspace);
  if (!found.length) return null;
  const words = split(text);
  // "a plate with four holes": features of the first part are not extra parts.
  const joined = / with /.test(text) && !/ and /.test(text) ? found.slice(0, 1) : found;
  return joined.map((item, i): Intent => {
    const before = words.slice(joined[i - 1]?.end ?? 0, item.start);
    const after = words.slice(item.end, joined[i + 1]?.start ?? words.length);
    const phrase = joined.length === 1 ? text : [...before, ...words.slice(item.start, item.end), ...after].join(' ');
    let quantity = 1;
    before.forEach((word, k) => {
      const next = before[k + 1] ?? '';
      if (/^\d+$/.test(word) && !/^(mm|cm|m|inche|ft|k|v|volt|by|x|tooth|teeth|degree|u|uf|percent|ohm|kilo\w*|micro\w*|nano\w*)$/.test(next) && !/^(by|x|m|nema|module)$/.test(before[k - 1] ?? '')) quantity = Number(word);
    });
    if (item.part.type === 'battery' && quantity === 9) quantity = 1;
    return { type: 'ADD_COMPONENT', part: item.part.type, count: Math.min(50, Math.max(1, quantity)), params: readParams(phrase, item.part, project), material: materialIn(phrase) ?? (joined.length === 1 ? material : null) };
  });
}

/** Turns speech or typed text into validated intents. */
export function parseCommand(input: string, ctx: Context): Parsed {
  const text = normalize(input).replace(/\s*[.,]\s*$/, '');
  if (!text) return { kind: 'unknown', heard: input };
  try {
    const intents: Intent[] = [];
    for (const clause of text.split(/\s*(?:\.|,)?\s*\b(?:and then|then|after that)\b\s*|\s+\.\s+/)) {
      if (!clause.trim()) continue;
      const parsed = parseClause(clause.trim().replace(/^and /, ''), ctx);
      if (!parsed) return { kind: 'unknown', heard: input };
      intents.push(...parsed);
    }
    return intents.length ? { kind: 'intents', intents } : { kind: 'unknown', heard: input };
  } catch (error) {
    if (error instanceof Clarify) return { kind: 'clarify', question: error.message };
    throw error;
  }
}
