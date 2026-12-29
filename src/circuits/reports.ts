import type { Entity, Project } from '../core/model';
import { knowledgeFor } from '../knowledge/records';
import { partDef } from '../parts/registry';
import { analyse } from './nets';

/** Quotes a value for CSV and stops spreadsheets from running it as a formula. */
export function csvCell(value: string | number): string {
  const raw = String(value);
  const text = typeof value === 'string' && /^[=+\-@\t]/.test(raw) && !/^[+-]?[\d.]+$/.test(raw) ? `'${raw}` : raw;
  return /[",\n']/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
export const toCsv = (rows: readonly (readonly (string | number)[])[]): string => rows.map((row) => row.map(csvCell).join(',')).join('\r\n');

export interface BomRow { quantity: number; name: string; value: string; category: string; partNumber: string; material: string; status: string; refs: string[] }

/** Equal parts are counted together. */
export function billOfMaterials(project: Project): BomRow[] {
  const { refs } = analyse(project);
  const rows = new Map<string, BomRow>();
  for (const entity of project.entities) {
    const def = partDef(entity.type);
    if (!def) continue;
    const key = entity.solid ? entity.id : `${entity.type}|${JSON.stringify(entity.params)}|${entity.material}`;
    const ref = refs.get(entity.id);
    const row = rows.get(key);
    if (row) {
      row.quantity++;
      if (ref) row.refs.push(ref);
      continue;
    }
    const record = knowledgeFor(entity);
    rows.set(key, {
      quantity: 1, name: entity.solid ? entity.name : def.name, value: def.value?.(entity.params) ?? sizeText(entity), category: def.category,
      partNumber: record?.partNumber ?? '', material: def.pins ? '' : (entity.material ?? ''), status: record?.status ?? 'user supplied', refs: ref ? [ref] : [],
    });
  }
  return [...rows.values()];
}

/** The main settings of a part, such as "Width 160, Depth 100". */
export function sizeText(entity: Entity): string {
  const def = partDef(entity.type);
  return (def?.params ?? []).filter((param) => param.kind !== 'flag' && param.key !== 'offset')
    .map((param) => `${param.label} ${entity.params[param.key]}${param.kind === 'length' ? ' mm' : ''}`).slice(0, 5).join(', ');
}

export const bomCsv = (project: Project): string => toCsv([
  ['Quantity', 'Part', 'Value or size', 'Part number', 'Category', 'Material', 'References', 'Data status'],
  ...billOfMaterials(project).map((row) => [row.quantity, row.name, row.value, row.partNumber, row.category, row.material, row.refs.join(' '), row.status]),
]);

export function pinMapCsv(project: Project): string {
  const circuit = analyse(project);
  const rows = circuit.nets.flatMap((net) => net.pins
    .filter((p) => project.wires.some((w) => [w.from, w.to].some((ref) => ref.entity === p.entity.id && ref.pin === p.pin.name)))
    .map((p) => [circuit.refs.get(p.entity.id)!, p.entity.name, p.pin.number, p.pin.name, p.pin.kind, net.name, p.pin.volts ?? '', p.pin.note ?? '']));
  return toCsv([['Reference', 'Part', 'Pin number', 'Pin', 'Type', 'Net', 'Volts', 'Note'], ...rows]);
}

export function connectionsCsv(project: Project): string {
  const circuit = analyse(project);
  const name = (id: string): string => project.entities.find((entity) => entity.id === id)?.name ?? '';
  return toCsv([
    ['From reference', 'From part', 'From pin', 'To reference', 'To part', 'To pin', 'Net', 'Colour'],
    ...project.wires.map((w) => [
      circuit.refs.get(w.from.entity) ?? '', name(w.from.entity), w.from.pin, circuit.refs.get(w.to.entity) ?? '', name(w.to.entity), w.to.pin,
      circuit.netOf(w.from.entity, w.from.pin)?.name ?? '', w.color,
    ]),
  ]);
}

const quote = (text: string): string => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** KiCad's netlist text format. Footprints are left empty for you to choose. */
export function kicadNetlist(project: Project): string {
  const circuit = analyse(project);
  const parts = circuit.parts.filter((entity) => entity.type !== 'breadboard');
  const components = parts.map((entity) =>
    `    (comp (ref ${quote(circuit.refs.get(entity.id)!)})\n      (value ${quote(partDef(entity.type)?.value?.(entity.params) ?? entity.name)})\n      (footprint "")\n      (description ${quote(entity.name)}))`);
  const nets = circuit.nets.map((net, i) =>
    `    (net (code ${quote(String(i + 1))}) (name ${quote(net.name)})\n${net.pins.filter((p) => p.entity.type !== 'breadboard')
      .map((p) => `      (node (ref ${quote(circuit.refs.get(p.entity.id)!)}) (pin ${quote(String(p.pin.number))}) (pinfunction ${quote(p.pin.name)}))`).join('\n')})`);
  return `(export (version "E")\n  (design\n    (source ${quote(project.name)})\n    (tool "HoloCAD"))\n  (components\n${components.join('\n')})\n  (nets\n${nets.join('\n')}))\n`;
}
