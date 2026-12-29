import type { Entity, Project } from '../core/model';
import { pinsOf } from '../geometry/entityGeometry';
import { partDef } from '../parts/registry';
import type { PinDef, SymbolKind } from '../parts/types';
import { analyse } from './nets';

/** An automatic 2D wiring diagram, always built from the same data as the 3D scene. */
export interface SchematicPin { readonly name: string; readonly x: number; readonly y: number; readonly dir: 1 | -1 }
export interface SchematicPart {
  readonly entity: Entity; readonly ref: string; readonly value: string; readonly symbol: SymbolKind;
  readonly x: number; readonly y: number; readonly w: number; readonly h: number;
  readonly pins: readonly SchematicPin[]; readonly unused: number;
}
export interface SchematicWire { readonly id: string; readonly color: string; readonly points: readonly (readonly [number, number])[] }
export interface SchematicLabel { readonly x: number; readonly y: number; readonly dir: 1 | -1; readonly text: string; readonly ground: boolean }
export interface Schematic {
  readonly width: number; readonly height: number;
  readonly parts: readonly SchematicPart[]; readonly wires: readonly SchematicWire[]; readonly labels: readonly SchematicLabel[];
}

const ROW = 26;
const LANE = 11;
const LABEL_SPACE = 74;
const BLOCK_WIDTH = 190;
const SYMBOL_WIDTH = 130;

export function layoutSchematic(project: Project): Schematic {
  const circuit = analyse(project);
  const items = circuit.parts.map((entity) => {
    const all = pinsOf(entity);
    const used = all.filter((pin) => circuit.netOf(entity.id, pin.name) && project.wires.some((w) =>
      (w.from.entity === entity.id && w.from.pin === pin.name) || (w.to.entity === entity.id && w.to.pin === pin.name)));
    const pins = all.length > 12 ? used : all;
    return { entity, def: partDef(entity.type)!, pins, links: used.length, unused: all.length - pins.length };
  });
  // The best-connected big parts stand in the middle; everything else sits on either side.
  const blocks = items.filter((item) => item.pins.length > 3 || item.unused > 0).sort((a, b) => b.links - a.links);
  const middle = new Set(blocks.slice(0, Math.max(1, Math.ceil(blocks.length / 3))).map((item) => item.entity.id));
  const side = new Map<string, -1 | 0 | 1>();
  const load = { left: 0, right: 0 };
  const height = (count: number): number => Math.max(count, 2) * ROW + 44;
  for (const item of items) {
    if (middle.has(item.entity.id)) side.set(item.entity.id, 0);
    else if (load.left < load.right) { side.set(item.entity.id, -1); load.left += height(item.pins.length); }
    else { side.set(item.entity.id, 1); load.right += height(item.pins.length); }
  }

  // Middle parts put each pin on the side its neighbour is on.
  const facing = (entity: Entity, pin: PinDef, index: number): 1 | -1 => {
    const own = side.get(entity.id);
    if (own === -1) return 1;
    if (own === 1) return -1;
    for (const wire of project.wires) {
      const other = wire.from.entity === entity.id && wire.from.pin === pin.name ? wire.to : wire.to.entity === entity.id && wire.to.pin === pin.name ? wire.from : null;
      const at = other ? side.get(other.entity) : undefined;
      if (at) return at;
    }
    return index % 2 ? 1 : -1;
  };

  const labelled = (entity: string, pin: string): { text: string; ground: boolean } | null => {
    const net = circuit.netOf(entity, pin);
    return net && (net.ground || net.supply !== null) ? { text: net.name, ground: net.ground } : null;
  };
  const drawn = project.wires.filter((wire) => !labelled(wire.from.entity, wire.from.pin));
  const channel = LABEL_SPACE + (drawn.length + 1) * LANE + 20;
  const busTop = 24;
  const top = busTop + (drawn.length + 1) * LANE + 20;
  const leftX = 24;
  const middleX = leftX + BLOCK_WIDTH + channel;
  const rightX = middleX + BLOCK_WIDTH + channel;
  const cursor = { [-1]: top, 0: top, 1: top } as Record<-1 | 0 | 1, number>;
  const parts: SchematicPart[] = [];
  const places = new Map<string, SchematicPin>();
  for (const item of items) {
    const column = side.get(item.entity.id)!;
    const symbol = item.def.symbol ?? 'block';
    const small = item.pins.length <= 3 && symbol !== 'block';
    const w = small ? SYMBOL_WIDTH : BLOCK_WIDTH;
    const sides = item.pins.map((pin, i) => facing(item.entity, pin, i));
    const rows = Math.max(sides.filter((d) => d === 1).length, sides.filter((d) => d === -1).length, 2);
    const h = rows * ROW + 12;
    const x = column === 0 ? middleX : column === -1 ? leftX + BLOCK_WIDTH - w : rightX;
    const y = cursor[column] + 24;
    cursor[column] = y + h + 22;
    const next = { [-1]: 0, 1: 0 } as Record<-1 | 1, number>;
    const pins = item.pins.map((pin, i): SchematicPin => {
      const dir = sides[i];
      const at = { name: pin.name, dir, x: dir === 1 ? x + w : x, y: y + 6 + ROW / 2 + next[dir]++ * ROW };
      places.set(`${item.entity.id}|${pin.name}`, at);
      return at;
    });
    parts.push({
      entity: item.entity, ref: circuit.refs.get(item.entity.id)!, value: item.def.value?.(item.entity.params) ?? item.entity.name,
      symbol, x, y, w, h, pins, unused: item.unused,
    });
  }

  const labels: SchematicLabel[] = [];
  for (const part of parts) {
    for (const pin of part.pins) {
      const label = labelled(part.entity.id, pin.name);
      if (label) labels.push({ x: pin.x, y: pin.y, dir: pin.dir, ...label });
    }
  }
  const wires = drawn.flatMap((wire, i): SchematicWire[] => {
    const a = places.get(`${wire.from.entity}|${wire.from.pin}`);
    const b = places.get(`${wire.to.entity}|${wire.to.pin}`);
    if (!a || !b) return [];
    const lane = LABEL_SPACE + (i + 1) * LANE;
    // Which gap between columns each pin looks into: 0 is left, 1 is right.
    const gapOf = (p: SchematicPin): 0 | 1 => (p.x + p.dir < middleX + BLOCK_WIDTH / 2 ? 0 : 1);
    const laneX = (gap: 0 | 1): number => (gap === 0 ? leftX + BLOCK_WIDTH : middleX + BLOCK_WIDTH) + lane;
    const [ga, gb] = [gapOf(a), gapOf(b)];
    const points: [number, number][] = ga === gb
      ? [[a.x, a.y], [laneX(ga), a.y], [laneX(ga), b.y], [b.x, b.y]]
      : [[a.x, a.y], [laneX(ga), a.y], [laneX(ga), busTop + i * LANE], [laneX(gb), busTop + i * LANE], [laneX(gb), b.y], [b.x, b.y]];
    return [{ id: wire.id, color: wire.color, points }];
  });
  return { width: rightX + BLOCK_WIDTH + 24, height: Math.max(cursor[-1], cursor[0], cursor[1], 200) + 20, parts, wires, labels };
}

const esc = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The usual drawing for a part, between two points on a vertical line at x. */
function symbolPath(kind: SymbolKind, x: number, y1: number, y2: number): string {
  const m = (y1 + y2) / 2;
  const lead = (a: number, b: number): string => `M${x} ${y1}V${a}M${x} ${b}V${y2}`;
  const triangle = `${lead(m - 9, m + 9)}M${x - 9} ${m - 9}H${x + 9}L${x} ${m + 9}Z`;
  switch (kind) {
    case 'resistor': return `${lead(m - 11, m + 11)}M${x - 6} ${m - 11}h12v22h-12Z`;
    case 'capacitor': return `${lead(m - 3, m + 3)}M${x - 11} ${m - 3}h22M${x - 11} ${m + 3}h22`;
    case 'inductor': return `${lead(m - 12, m + 12)}M${x} ${m - 12}${'a4 4 0 0 1 0 8'.repeat(3)}`;
    case 'diode': return `${triangle}M${x - 9} ${m + 9}h18`;
    case 'zener': return `${triangle}M${x - 13} ${m + 5}l4 4h18l4 4`;
    case 'led': return `${triangle}M${x - 9} ${m + 9}h18M${x + 12} ${m - 4}l8 -6m-4 0h4v4M${x + 12} ${m + 5}l8 -6m-4 0h4v4`;
    case 'battery': return `${lead(m - 4, m + 4)}M${x - 7} ${m - 4}h14M${x - 13} ${m + 4}h26`;
    case 'switch': return `${lead(m - 10, m + 10)}M${x} ${m + 10}L${x + 11} ${m - 9}`;
    default: return '';
  }
}

/** Draws the schematic as SVG text. Element ids let the app link it to the 3D parts. */
export function schematicSvg(project: Project, selection: ReadonlySet<string> = new Set(), standalone = false): string {
  const s = layoutSchematic(project);
  const out: string[] = [];
  for (const wire of s.wires) {
    out.push(`<polyline class="net" data-wire="${esc(wire.id)}" points="${wire.points.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${esc(wire.color)}" stroke-width="2"/>`);
  }
  for (const label of s.labels) {
    const x = label.x + label.dir * 16;
    const color = label.ground ? '#8fa9b3' : '#ffb648';
    out.push(`<path d="M${label.x} ${label.y}H${x}" stroke="${color}" stroke-width="2"/><text x="${x + label.dir * 4}" y="${label.y + 4}" fill="${color}" font-size="12" text-anchor="${label.dir === 1 ? 'start' : 'end'}">${esc(label.text)}</text>`);
  }
  for (const part of s.parts) {
    const color = selection.has(part.entity.id) ? '#3fd8ff' : '#4f8797';
    const items = [`<rect x="${part.x}" y="${part.y}" width="${part.w}" height="${part.h}" rx="4" fill="#0b161b" stroke="${color}" stroke-width="${selection.has(part.entity.id) ? 2.5 : 1.5}"/>`];
    items.push(`<text x="${part.x}" y="${part.y - 7}" fill="#dcebf0" font-size="13">${esc(part.ref)}  ${esc(part.value)}</text>`);
    const drawing = part.pins.length === 2 && part.symbol !== 'block' && part.symbol !== 'none';
    if (drawing) {
      const x = part.x + part.w / 2;
      const [a, b] = part.symbol === 'battery' ? [part.pins[1], part.pins[0]] : part.pins;
      items.push(`<path d="${symbolPath(part.symbol, x, Math.min(a.y, b.y), Math.max(a.y, b.y))}M${a.x} ${a.y}H${x}M${b.x} ${b.y}H${x}" fill="none" stroke="#dcebf0" stroke-width="1.6"/>`);
    }
    for (const pin of part.pins) {
      items.push(`<circle cx="${pin.x}" cy="${pin.y}" r="3" fill="${color}"/>`);
      items.push(`<text x="${pin.x - pin.dir * 9}" y="${pin.y + (drawing ? -4 : 4)}" fill="#8fa9b3" font-size="${drawing ? 10 : 12}" text-anchor="${pin.dir === 1 ? 'end' : 'start'}">${esc(pin.name)}</text>`);
    }
    if (part.unused) items.push(`<text x="${part.x + part.w / 2}" y="${part.y + part.h - 5}" fill="#6f8891" font-size="10" text-anchor="middle">${part.unused} unused pins hidden</text>`);
    out.push(`<g data-entity="${esc(part.entity.id)}">${items.join('')}</g>`);
  }
  const frame = standalone ? `<rect width="100%" height="100%" fill="#05080b"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s.width} ${s.height}" width="${s.width}" height="${s.height}" font-family="Segoe UI, system-ui, sans-serif">${frame}${out.join('')}</svg>`;
}
