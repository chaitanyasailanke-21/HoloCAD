import { checkCircuit } from '../circuits/rules';
import { findEntity, type Entity, type Project } from '../core/model';
import { formatLength } from '../core/units';
import { boundsOf, pinsOf } from '../geometry/entityGeometry';
import { knowledgeFor, recordOf, type KnowledgeRecord } from '../knowledge/records';
import { partDef, PARTS } from '../parts/registry';
import type { PinDef } from '../parts/types';

export interface Answer { readonly text: string; readonly source?: string; readonly status?: string }

const trust = (record: KnowledgeRecord | undefined): Pick<Answer, 'source' | 'status'> => ({ source: record?.source, status: record?.status });

/** What works with a part, from its record and pin voltages. */
export function compatible(project: Project, target: string | null): Answer {
  const subject = lookUp(project, target);
  if (!subject) return { text: 'Select a part first, then ask what works with it.' };
  const { type, name } = subject;
  const direct = recordOf(partDef(type)?.knowledge)?.works ?? [];
  const reverse = PARTS.filter((part) => recordOf(part.knowledge)?.works?.includes(type)).map((part) => part.type);
  const matches = [...new Set([...direct, ...reverse])].map((id) => partDef(id)?.name).filter(Boolean);
  const pins = partDef(type)?.pins ? pinsOf({ ...subject.entity, type, params: subject.entity.params }) : [];
  if (!matches.length && !pins.length) return { text: `I have no connection data for ${name}. It has no electrical pins, but you can attach, align or bolt it to other parts.` };
  if (!matches.length) return { text: `${name} has pins ${pins.map((pin) => pin.name).slice(0, 8).join(', ')}. I have no list of tested partners for it, so compare voltages in its datasheet.`, ...trust(recordOf(partDef(type)?.knowledge)) };
  const i2c = pins.some((pin) => /SDA/.test(pin.name) || /SDA/.test(pin.note ?? ''));
  return { text: `${name} commonly works with: ${matches.join(', ')}.${i2c ? ' Join SDA to SDA and SCL to SCL, plus power and ground.' : ' Join the grounds, and check that signal voltages match.'}`, ...trust(recordOf(partDef(type)?.knowledge)) };
}

/** Whether one part can feed another, judged only from recorded pin voltages. */
export function canPower(project: Project, load: string | null, source: string | null): Answer {
  const a = lookUp(project, load);
  const b = lookUp(project, source);
  if (!a || !b) return { text: 'Tell me both parts, for example: can I power the MAX30102 from the ESP32?' };
  if (a.type === b.type) return { text: 'Choose two different parts.' };
  const inputs = pinsOf(a.entity).filter((pin) => pin.kind === 'power-in');
  const outputs = pinsOf(b.entity).filter((pin) => pin.kind === 'power-out');
  if (!inputs.length) return { text: `${a.name} has no supply pin in my data, so I cannot say.` };
  if (!outputs.length) return { text: `${b.name} has no supply output in my data. It cannot power other parts.` };
  const fits = (out: PinDef, into: PinDef): boolean => out.volts !== undefined && out.volts >= (into.min ?? out.volts) && out.volts <= (into.max ?? out.volts);
  const pair = inputs.flatMap((into) => outputs.map((out) => ({ into, out }))).find(({ into, out }) => fits(out, into));
  const status = [knowledgeFor(a.entity)?.status, knowledgeFor(b.entity)?.status].includes('unverified') ? 'unverified' : knowledgeFor(a.entity)?.status;
  const range = (pin: PinDef): string => (pin.min !== undefined && pin.max !== undefined ? `${pin.min} V to ${pin.max} V` : `${pin.volts ?? '?'} V`);
  if (!pair) return { text: `The voltages do not match. ${a.name} needs ${range(inputs[0])} at ${inputs[0].name}, and ${b.name} gives ${outputs.map((pin) => `${pin.volts} V at ${pin.name}`).join(' or ')}. Use a regulator or converter.`, status };
  return { text: `The voltage fits: ${b.name} ${pair.out.name} gives ${pair.out.volts} V and ${a.name} ${pair.into.name} accepts ${range(pair.into)}. I have no current rating for that output here, so check that it can supply enough current. Also join the grounds.`, status };
}

export function describePins(project: Project, target: string | null): Answer {
  const subject = lookUp(project, target);
  if (!subject) return { text: 'Select a part first, then ask about its pins.' };
  const pins = pinsOf(subject.entity);
  if (!pins.length) return { text: `${subject.name} has no electrical pins.` };
  const list = pins.slice(0, 14).map((pin) => `${pin.name}${pin.note ? ` (${pin.note.replace(/\.$/, '')})` : ''}`).join(', ');
  return { text: `${subject.name} has ${pins.length} pins: ${list}${pins.length > 14 ? ', and more in the pin table' : ''}.`, ...trust(knowledgeFor(subject.entity)) };
}

export function explain(project: Project, target: string | null): Answer {
  const subject = lookUp(project, target);
  if (!subject) return { text: 'I only know the parts in this library. Name one, or select it.' };
  const record = knowledgeFor(subject.entity);
  if (!record) return { text: `${subject.name} is a ${partDef(subject.type)?.category.toLowerCase() ?? 'custom'} part you made. I have no extra data on it.` };
  const facts = record.facts.slice(0, 4).map(([label, value, own]) => `${label}: ${value}${own ? ` (${own})` : ''}`).join('. ');
  return { text: `${record.name}: ${record.summary}${facts ? ` ${facts}.` : ''}${record.notes ? ` ${record.notes}` : ''}`, ...trust(record) };
}

export function sizeOf(project: Project, target: string | null): Answer {
  const entity = target ? findEntity(project, target) : undefined;
  if (!entity) return { text: 'Select a part first, then ask its size.' };
  const { min, max } = boundsOf(entity, project);
  const show = (mm: number): string => formatLength(mm, project.units);
  return { text: `${entity.name} is ${show(max.x - min.x)} wide, ${show(max.y - min.y)} high and ${show(max.z - min.z)} deep.` };
}

export function countParts(project: Project): Answer {
  return { text: `The project has ${project.entities.length} parts and ${project.wires.length} wires.` };
}

export function checkSummary(project: Project): Answer {
  if (!project.wires.length) return { text: 'There are no wires to check yet.' };
  const issues = checkCircuit(project);
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.filter((issue) => issue.severity === 'warning').length;
  if (!errors && !warnings) return { text: 'I found no common wiring mistakes. That is not proof that the circuit is safe or complete.' };
  return { text: `I found ${errors} ${errors === 1 ? 'error' : 'errors'} and ${warnings} ${warnings === 1 ? 'warning' : 'warnings'}. First: ${issues[0].title}. ${issues[0].detail}` };
}

/** A part in the project, or a library part described with its normal settings. */
function lookUp(project: Project, target: string | null): { type: string; name: string; entity: Pick<Entity, 'type' | 'params'> & Entity } | null {
  if (!target) return null;
  const entity = findEntity(project, target);
  if (entity) return { type: entity.type, name: entity.name, entity };
  const def = partDef(target);
  if (!def) return null;
  const params = Object.fromEntries(def.params.map((param) => [param.key, param.default]));
  return { type: def.type, name: def.name, entity: { id: '', type: def.type, name: def.name, params } as unknown as Entity };
}
