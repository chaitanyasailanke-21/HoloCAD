import * as THREE from 'three';
import type { Params, Vec3 } from '../core/model';
import { box, cylinder, extrudeUp, lathe, piece, punch, rectangle, sweep, tube } from '../geometry/shapes';
import { choice, count, len, n, num, s } from './params';
import type { PartDef, Piece, PinDef, PinKind } from './types';

const PITCH = 2.54;
const T = 1.6;
const GOLD = 0xd9b45a, BLACK = 0x15181a, SILVER = 0xc4cacd, WHITE = 0xe8ecec;
const PCB = { blue: 0x174a7c, green: 0x1c5b3c, black: 0x1a1d20, red: 0x7c2323, purple: 0x4a2f63 };

type PinSpec = Omit<PinDef, 'number' | 'position'>;
const pin = (name: string, kind: PinKind, extra: Partial<PinSpec> = {}): PinSpec => ({ name, kind, ...extra });
const gnd = (name = 'GND'): PinSpec => pin(name, 'ground');
const io33 = (name: string, note?: string): PinSpec => pin(name, 'io', { volts: 3.3, max: 3.6, note });
const in33 = (name: string, note?: string): PinSpec => pin(name, 'input', { volts: 3.3, max: 3.6, note });
const io5 = (name: string, note?: string): PinSpec => pin(name, 'io', { volts: 5, max: 5.5, note });

/** Positions a list of pins along a straight header. */
function header(specs: readonly PinSpec[], from: Vec3, step: Vec3, firstNumber = 1): PinDef[] {
  return specs.map((spec, i) => ({
    ...spec, number: firstNumber + i, position: [from[0] + step[0] * i, from[1] + step[1] * i, from[2] + step[2] * i],
  }));
}

/** Small gold pads mark every pin of a board. */
const pads = (pins: readonly PinDef[], y = T): Piece[] => pins.map((p) => piece(box(1.6, 0.4, 1.6, p.position[0], y + 0.1, p.position[2]), GOLD));

function def(part: Omit<PartDef, 'workspaces' | 'fixedSize'> & { fixedSize?: boolean }): PartDef {
  return { workspaces: ['electronics'], fixedSize: true, symbol: 'block', ...part };
}

interface ModuleSpec {
  type: string; name: string; category: string; keywords: string[]; knowledge?: string; prefix?: string;
  w: number; d: number; color: number; pins: PinSpec[]; extra?: () => Piece[]; estimated?: boolean;
}

/** A breakout board with one row of pins along its front edge. */
function module(spec: ModuleSpec): PartDef {
  const pins = header(spec.pins, [(-(spec.pins.length - 1) * PITCH) / 2, T, spec.d / 2 - 1.8], [PITCH, 0, 0]);
  return def({
    type: spec.type, name: spec.name, category: spec.category, keywords: spec.keywords, knowledge: spec.knowledge ?? spec.type,
    prefix: spec.prefix ?? 'U', params: [],
    simplification: 'Module boards vary between sellers. Check the size and pin order printed on yours.',
    build: () => [piece(box(spec.w, T, spec.d, 0, T / 2, 0), spec.color), ...pads(pins), ...(spec.extra?.() ?? [])],
    pins: () => pins,
  });
}

/* ---------- Development boards ---------- */

// Order and names from Espressif's ESP32-DevKitC V4 guide, tables J2 and J3.
const FLASH = 'Used by the flash memory. Espressif says to avoid it.';
const STRAP = 'Strapping pin: its level at power-up changes how the board boots.';
const J2 = [
  pin('3V3', 'power-out', { volts: 3.3 }), pin('EN', 'control', { max: 3.6, note: 'Reset' }), in33('IO36', 'Labelled VP. Input only.'),
  in33('IO39', 'Labelled VN. Input only.'), in33('IO34', 'Input only.'), in33('IO35', 'Input only.'), io33('IO32'), io33('IO33'), io33('IO25'),
  io33('IO26'), io33('IO27'), io33('IO14'), io33('IO12', STRAP), gnd('GND'), io33('IO13'), io33('IO9', FLASH), io33('IO10', FLASH),
  io33('IO11', FLASH), pin('5V', 'power-in', { volts: 5, min: 4.5, max: 5.5, note: 'Supplies 5 V when USB is plugged in. Otherwise feed 5 V here.' }),
];
const J3 = [
  gnd('GND2'), io33('IO23'), io33('IO22', 'Usual I2C clock (SCL)'), io33('IO1', 'Serial transmit (TX)'), io33('IO3', 'Serial receive (RX)'),
  io33('IO21', 'Usual I2C data (SDA)'), gnd('GND3'), io33('IO19'), io33('IO18'), io33('IO5', STRAP), io33('IO17'), io33('IO16'), io33('IO4'),
  io33('IO0', STRAP), io33('IO2', STRAP), io33('IO15', STRAP), io33('IO8', FLASH), io33('IO7', FLASH), io33('IO6', FLASH),
];

const esp32Pins = (() => {
  const x = -(18 * PITCH) / 2;
  return [...header(J2, [x, T, 11.43], [PITCH, 0, 0]), ...header(J3, [x, T, -11.43], [PITCH, 0, 0], 20)];
})();

const CAM_A = [pin('5V', 'power-in', { volts: 5, min: 4.5, max: 5.5 }), gnd('GND'), io33('IO12', STRAP), io33('IO13'), io33('IO15', STRAP), io33('IO14'), io33('IO2', STRAP), io33('IO4', 'Also drives the flash LED')];
const CAM_B = [pin('3V3', 'power-out', { volts: 3.3 }), io33('IO16', 'Used by the extra memory'), io33('IO0', STRAP), gnd('GND2'), pin('VCC', 'power-out', { volts: 3.3, note: 'Output. 3.3 V by default.' }), io33('U0R', 'Serial receive, GPIO3'), io33('U0T', 'Serial transmit, GPIO1'), gnd('GND3')];
const camPins = [...header(CAM_A, [-11.43, T, -8.89], [0, 0, PITCH]), ...header(CAM_B, [11.43, T, -8.89], [0, 0, PITCH], 9)];

const unoPins = (() => {
  const power = [pin('IOREF', 'power-out', { volts: 5 }), pin('RESET', 'control', { max: 5.5 }), pin('3V3', 'power-out', { volts: 3.3 }), pin('5V', 'power-out', { volts: 5 }), gnd('GND'), gnd('GND2'), pin('VIN', 'power-in', { min: 7, max: 12 })];
  const analog = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].map((name) => io5(name));
  const low = Array.from({ length: 8 }, (_, i) => io5(`D${i}`, i < 2 ? 'Also used by USB serial' : undefined));
  const high = [...Array.from({ length: 6 }, (_, i) => io5(`D${i + 8}`)), gnd('GND3'), pin('AREF', 'input', { max: 5.5 }), io5('SDA'), io5('SCL')];
  return [
    ...header(power, [-4, 9, 24.1], [PITCH, 0, 0]), ...header(analog, [16.3, 9, 24.1], [PITCH, 0, 0], 8),
    ...header(low, [29, 9, -24.1], [-PITCH, 0, 0], 14), ...header(high, [7.2, 9, -24.1], [-PITCH, 0, 0], 22),
  ];
})();

const nanoPins = (() => {
  const a = [io5('D13'), pin('3V3', 'power-out', { volts: 3.3 }), pin('AREF', 'input', { max: 5.5 }), ...Array.from({ length: 6 }, (_, i) => io5(`A${i}`)), pin('A6', 'input', { max: 5.5 }), pin('A7', 'input', { max: 5.5 }), pin('5V', 'power-out', { volts: 5 }), pin('RST', 'control', { max: 5.5 }), gnd('GND'), pin('VIN', 'power-in', { min: 7, max: 12 })];
  const b = [...Array.from({ length: 11 }, (_, i) => io5(`D${12 - i}`)), gnd('GND2'), pin('RST2', 'control', { max: 5.5 }), io5('RX0'), io5('TX1')];
  const x = -(14 * PITCH) / 2;
  return [...header(a, [x, T, 7.62], [PITCH, 0, 0]), ...header(b, [x, T, -7.62], [PITCH, 0, 0], 16)];
})();

const PI_NAMES = '3V3,5V,GPIO2,5V_2,GPIO3,GND,GPIO4,GPIO14,GND_2,GPIO15,GPIO17,GPIO18,GPIO27,GND_3,GPIO22,GPIO23,3V3_2,GPIO24,GPIO10,GND_4,GPIO9,GPIO25,GPIO11,GPIO8,GND_5,GPIO7,GPIO0,GPIO1,GPIO5,GND_6,GPIO6,GPIO12,GPIO13,GND_7,GPIO19,GPIO16,GPIO26,GPIO20,GND_8,GPIO21'.split(',');
const piPins: PinDef[] = PI_NAMES.map((name, i) => {
  const spec = name.startsWith('3V3') ? pin(name, 'power-out', { volts: 3.3 }) : name.startsWith('5V') ? pin(name, 'power-in', { volts: 5, min: 4.75, max: 5.25 }) : name.startsWith('GND') ? gnd(name) : io33(name);
  return { ...spec, number: i + 1, position: [-39.5 + Math.floor(i / 2) * PITCH, 8, -23 + (i % 2 ? -PITCH : 0)] };
});

/* ---------- Two-terminal parts ---------- */

const leads = (length: number): PinDef[] => header([pin('1', 'passive'), pin('2', 'passive')], [-length / 2, 0.4, 0], [length, 0, 0]);
/** Wire legs bent down to the board, like a through-hole part. */
const leadWire = (span: number, y: number): Piece => piece(sweep([[-span / 2, 0, 0], [-span / 2, y, 0], [0, y, 0], [span / 2, y, 0], [span / 2, 0, 0]].map((p) => new THREE.Vector3(...p)), 0.3, 0, 8), SILVER);

const BANDS = [0x101010, 0x6b3f1d, 0xb3261e, 0xd9691e, 0xe2c22b, 0x2e7d3a, 0x2456a6, 0x6d3a91, 0x7b8083, 0xf2f2f2];

export function formatOhms(value: number): string {
  const [v, unit] = value >= 1e6 ? [value / 1e6, 'M'] : value >= 1e3 ? [value / 1e3, 'k'] : [value, ''];
  return `${Number(v.toPrecision(3))} ${unit}Ω`;
}
export const formatFarads = (uf: number): string => (uf >= 1 ? `${uf} µF` : uf >= 0.001 ? `${Number((uf * 1000).toPrecision(3))} nF` : `${Number((uf * 1e6).toPrecision(3))} pF`);

function resistorBands(ohms: number): number[] {
  const exponent = Math.max(Math.floor(Math.log10(ohms)) - 1, 0);
  const digits = Math.min(Math.round(ohms / 10 ** exponent), 99);
  return [BANDS[Math.floor(digits / 10)], BANDS[digits % 10], BANDS[Math.min(exponent, 9)], 0xc9a227];
}

/** A flat-sided plastic TO-92 body. */
const to92 = (): Piece => {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 2.3, -Math.PI * 0.22, Math.PI * 1.22, false);
  shape.closePath();
  return piece(extrudeUp(shape, 4.6).translate(0, 7, 0), BLACK);
};
const threeLegs = (names: PinSpec[]): PinDef[] => header(names, [-PITCH, 0.4, 0], [PITCH, 0, 0]);
const legPieces = (height = 5): Piece[] => [-1, 0, 1].map((i) => piece(box(0.5, height, 0.5, i * PITCH, height / 2, 0), SILVER));
const to220 = (): Piece[] => {
  const tab = rectangle(10, 6.5);
  punch(tab, 0, 0.5, 1.8);
  return [
    ...legPieces(8), piece(box(10, 9, 4.4, 0, 12.5, 0), BLACK),
    piece(extrudeUp(tab, 1.3).rotateX(Math.PI / 2).translate(0, 20.2, -1.5), SILVER),
  ];
};

const TRANSISTORS: Record<string, { kind: 'npn' | 'pnp'; order: string[] }> = {
  'P2N2222A (NPN)': { kind: 'npn', order: ['C', 'B', 'E'] }, 'BC547 (NPN)': { kind: 'npn', order: ['C', 'B', 'E'] },
  '2N3906 (PNP)': { kind: 'pnp', order: ['E', 'B', 'C'] }, 'BC557 (PNP)': { kind: 'pnp', order: ['C', 'B', 'E'] },
};
const TERMINAL: Record<string, string> = { C: 'Collector', B: 'Base', E: 'Emitter' };

const transistor = (type: string, name: string, kind: 'npn' | 'pnp'): PartDef => {
  const variants = Object.keys(TRANSISTORS).filter((key) => TRANSISTORS[key].kind === kind);
  return def({
    type, name, category: 'Semiconductors', keywords: ['transistor', 'bjt', kind], prefix: 'Q', symbol: kind, knowledge: type,
    params: [choice('variant', 'Part number', variants)], value: (p) => s(p, 'variant').split(' ')[0],
    build: () => [to92(), ...legPieces()],
    pins: (p) => threeLegs((TRANSISTORS[s(p, 'variant')] ?? TRANSISTORS[variants[0]]).order.map((t) => pin(t, t === 'B' ? 'control' : 'passive', { note: TERMINAL[t] }))),
  });
};

const ICS: Record<string, PinSpec[]> = {
  'NE555 timer': [gnd('GND'), pin('TRIG', 'input'), pin('OUT', 'output'), pin('RESET', 'input'), pin('CTRL', 'input'), pin('THRES', 'input'), pin('DISCH', 'passive'), pin('VCC', 'power-in', { min: 4.5, max: 16 })],
  'LM358 op-amp': [pin('OUTA', 'output'), pin('INA-', 'input'), pin('INA+', 'input'), gnd('V-'), pin('INB+', 'input'), pin('INB-', 'input'), pin('OUTB', 'output'), pin('V+', 'power-in', { min: 3, max: 32 })],
};
const icPins = (p: Params): PinSpec[] => ICS[s(p, 'variant')] ?? Array.from({ length: Math.max(4, Math.round(n(p, 'pins') / 2) * 2) }, (_, i) => pin(String(i + 1), 'passive'));

const BATTERIES: Record<string, { volts: number; build: () => Piece[]; span: number; axis: 'x' | 'z' }> = {
  '18650 Li-ion (3.7 V)': { volts: 3.7, span: 65, axis: 'x', build: () => [piece(cylinder(9, 64, 0, 0, 0).rotateZ(Math.PI / 2).translate(-0.5, 9, 0), 0x2c6f9e), piece(cylinder(3, 1.5, 0, 0, 0, 20).rotateZ(Math.PI / 2).translate(32.2, 9, 0), SILVER)] },
  'LiPo pouch (3.7 V)': { volts: 3.7, span: 6, axis: 'z', build: () => [piece(box(50, 6, 34, 0, 3, 0), 0xb8bdc1), piece(box(4, 3, 34, 24, 3, 0), 0xc99b2f)] },
  '2 x AA (3 V)': { volts: 3, span: 57, axis: 'x', build: () => [piece(box(58, 4, 32, 0, 2, 0), BLACK), piece(cylinder(7, 50).rotateZ(Math.PI / 2).translate(0, 9, -7.5), 0x3b4a3a), piece(cylinder(7, 50).rotateZ(Math.PI / 2).translate(0, 9, 7.5), 0x3b4a3a)] },
  '9 V block': { volts: 9, span: 13, axis: 'z', build: () => [piece(box(48.5, 17.5, 26.5, 0, 8.75, 0), 0x31383c)] },
};
const battery = (p: Params) => BATTERIES[s(p, 'variant')] ?? BATTERIES['18650 Li-ion (3.7 V)'];

export const ELECTRONICS: readonly PartDef[] = [
  def({
    type: 'esp32-devkit', name: 'ESP32 DevKitC', category: 'Boards', keywords: ['esp32', 'esp 32', 'wroom', 'development board', 'microcontroller', 'esp32 development board'],
    knowledge: 'esp32-devkit', prefix: 'U', params: [choice('module', 'Module', ['ESP32-WROOM-32E', 'ESP32-WROOM-32UE'])],
    simplification: 'Pin names and order follow Espressif. The board outline is approximate.',
    build: () => [
      piece(box(54.4, T, 27.9, 0, T / 2, 0), PCB.black), piece(box(25.5, 0.8, 18, 13, T + 0.4, 0), 0x22282c), piece(box(17, 2.3, 16, 10, T + 1.95, 0), SILVER),
      piece(box(5.6, 2.6, 7.8, -25.2, T + 1.3, 0), SILVER), piece(box(5, 1, 5, -10, T + 0.5, 0), BLACK), ...pads(esp32Pins),
    ],
    pins: () => esp32Pins,
  }),
  def({
    type: 'esp32-cam', name: 'ESP32-CAM', category: 'Boards', keywords: ['esp32 cam', 'esp 32 cam', 'esp32 camera', 'camera module', 'ai thinker', 'camera board'],
    knowledge: 'esp32-cam', prefix: 'U', params: [], simplification: 'Outline and pin order follow the common AI-Thinker board. Compare with the printing on yours.',
    build: () => [
      piece(box(27, T, 40.5, 0, T / 2, 0), PCB.black), piece(box(16, 2.4, 17.6, 0, T + 1.2, -8), SILVER),
      piece(box(8.5, 5, 8.5, 0, T + 2.5, 9), BLACK), piece(cylinder(3.6, 3, 0, T + 6.5, 9, 28), 0x2a2f33), piece(cylinder(1.8, 0.4, 0, T + 8.1, 9, 20), 0x3b6ea0),
      piece(box(3, 1, 3, 9, T + 0.5, 16), 0xf3e6a0), ...pads(camPins),
    ],
    pins: () => camPins,
  }),
  def({
    type: 'arduino-uno', name: 'Arduino Uno R3', category: 'Boards', keywords: ['arduino', 'uno', 'atmega328'], knowledge: 'arduino-uno', prefix: 'U', params: [],
    build: () => [
      piece(box(68.6, T, 53.4, 0, T / 2, 0), 0x1a6f7c), piece(box(16, 11, 12, -32, T + 5.5, -9), SILVER), piece(box(14, 11, 9, -30, T + 5.5, 20), BLACK),
      piece(box(35.5, 4, 7.5, 13, T + 2, 12), BLACK), piece(box(18, 8.5, 2.5, 3.6, T + 4.2, 24.1), BLACK), piece(box(15.5, 8.5, 2.5, 22.6, T + 4.2, 24.1), BLACK),
      piece(box(20.5, 8.5, 2.5, 20.1, T + 4.2, -24.1), BLACK), piece(box(25.5, 8.5, 2.5, -4.2, T + 4.2, -24.1), BLACK),
    ],
    pins: () => unoPins,
  }),
  def({
    type: 'arduino-nano', name: 'Arduino Nano', category: 'Boards', keywords: ['nano'], knowledge: 'arduino-nano', prefix: 'U', params: [],
    build: () => [piece(box(45, T, 18, 0, T / 2, 0), PCB.blue), piece(box(7, 3.9, 7.5, -20, T + 2, 0), SILVER), piece(box(7, 1, 7, 2, T + 0.5, 0).rotateY(Math.PI / 4), BLACK), ...pads(nanoPins)],
    pins: () => nanoPins,
  }),
  def({
    type: 'raspberry-pi', name: 'Raspberry Pi style board', category: 'Boards', keywords: ['raspberry', 'raspberry pi', 'pi', 'single board computer'], knowledge: 'raspberry-pi', prefix: 'U', params: [],
    simplification: 'Shows the standard 40-pin header and board outline. Other connectors are simplified.',
    build: () => [
      piece(box(85, T, 56, 0, T / 2, 0), PCB.green), piece(box(51, 8, 5, -15.3, T + 4, -24.3), BLACK), piece(box(15, 2.4, 15, -13, T + 1.2, 0), SILVER),
      piece(box(17.5, 15.5, 15, 35, T + 7.7, -10), SILVER), piece(box(17.5, 15.5, 15, 35, T + 7.7, 8), SILVER),
    ],
    pins: () => piPins,
  }),
  def({
    type: 'breadboard', name: 'Breadboard', category: 'Boards', keywords: ['bread board', 'prototype board', 'protoboard'], knowledge: 'breadboard', prefix: 'BB', symbol: 'none',
    params: [count('rows', 'Rows', 30, 10, 63)],
    build: (p) => {
      const rows = n(p, 'rows'), L = rows * PITCH + 8;
      return [
        piece(box(L, 8.5, 54.5, 0, 4.25, 0), WHITE), piece(box(L, 0.2, 2, 0, 8.55, 0), 0xaab2b5),
        piece(box(L - 6, 0.2, 0.7, 0, 8.6, 26.3), 0xb3261e), piece(box(L - 6, 0.2, 0.7, 0, 8.6, 18.6), 0x2456a6),
        piece(box(L - 6, 0.2, 0.7, 0, 8.6, -26.3), 0x2456a6), piece(box(L - 6, 0.2, 0.7, 0, 8.6, -18.6), 0xb3261e),
        ...Array.from({ length: rows }, (_, r) => [-1, 1].map((side) => piece(box(1, 0.1, 11.2, (r - (rows - 1) / 2) * PITCH, 8.6, side * 9), 0x8d979b))).flat(),
      ];
    },
    pins: (p) => {
      const rows = n(p, 'rows');
      const rails: PinDef[] = [['+A', 24.6], ['-A', 20.4], ['+B', -20.4], ['-B', -24.6]].map(([name, z], i) => ({ name: String(name), kind: 'passive', number: i + 1, internal: String(name), note: 'Power rail', position: [-((rows - 1) / 2) * PITCH, 8.6, Number(z)] }));
      const strips = Array.from({ length: rows }, (_, r) => (['a', 'b'] as const).map((side, k): PinDef => ({
        name: `${r + 1}${side}`, kind: 'passive', number: 5 + r * 2 + k, note: 'Five joined holes', position: [(r - (rows - 1) / 2) * PITCH, 8.6, side === 'a' ? 9 : -9],
      }))).flat();
      return [...rails, ...strips];
    },
  }),
  def({
    type: 'resistor', name: 'Resistor', category: 'Passive', keywords: ['ohm', 'resistance'], prefix: 'R', symbol: 'resistor', knowledge: 'resistor',
    params: [num('ohms', 'Resistance', 220, 0.1, 1e8, 'Ω'), num('watts', 'Power rating', 0.25, 0.06, 10, 'W')], value: (p) => formatOhms(n(p, 'ohms')),
    build: (p) => {
      const L = n(p, 'watts') > 0.5 ? 11 : 6.3, r = n(p, 'watts') > 0.5 ? 2.2 : 1.2;
      return [
        leadWire(L + 6, r + 0.4), piece(cylinder(r, L, 0, 0, 0, 24).rotateZ(Math.PI / 2).translate(0, r + 0.4, 0), 0xd3b88c),
        ...resistorBands(n(p, 'ohms')).map((color, i) => piece(cylinder(r + 0.06, L * 0.09, 0, 0, 0, 24).rotateZ(Math.PI / 2).translate(L * (-0.32 + i * 0.2), r + 0.4, 0), color)),
      ];
    },
    pins: (p) => leads(n(p, 'watts') > 0.5 ? 17 : 12.3),
  }),
  def({
    type: 'capacitor', name: 'Capacitor', category: 'Passive', keywords: ['cap', 'electrolytic', 'ceramic', 'farad'], prefix: 'C', symbol: 'capacitor', knowledge: 'capacitor',
    params: [choice('kind', 'Kind', ['Ceramic', 'Electrolytic']), num('uf', 'Capacitance', 0.1, 1e-6, 1e5, 'µF'), num('volts', 'Voltage rating', 25, 1, 1000, 'V')],
    value: (p) => formatFarads(n(p, 'uf')),
    build: (p) => (s(p, 'kind') === 'Electrolytic'
      ? [piece(cylinder(3.2, 11, 0, 7, 0, 32), 0x1c3557), piece(box(2, 11, 0.5, -0.5, 7, 3.05), 0x9fb0bd), ...[-1.27, 1.27].map((x) => piece(box(0.5, 1.8, 0.5, x, 0.9, 0), SILVER))]
      : [piece(cylinder(2.6, 2, 0, 0, 0, 28).rotateX(Math.PI / 2).translate(0, 6, 0), 0xc78a35), ...[-1.27, 1.27].map((x) => piece(box(0.5, 4.4, 0.5, x, 2.2, 0), SILVER))]),
    pins: (p) => header(s(p, 'kind') === 'Electrolytic' ? [pin('+', 'passive'), pin('-', 'passive')] : [pin('1', 'passive'), pin('2', 'passive')], [-1.27, 0.4, 0], [PITCH, 0, 0]),
  }),
  def({
    type: 'inductor', name: 'Inductor', category: 'Passive', keywords: ['coil', 'choke', 'henry'], prefix: 'L', symbol: 'inductor', knowledge: 'inductor',
    params: [num('uh', 'Inductance', 100, 0.001, 1e7, 'µH')], value: (p) => `${n(p, 'uh')} µH`,
    build: () => [leadWire(14, 3.2), piece(cylinder(2.8, 8, 0, 0, 0, 24).rotateZ(Math.PI / 2).translate(0, 3.2, 0), 0x9a5a2c), ...[-4.4, 4.4].map((x) => piece(cylinder(3.2, 0.9, 0, 0, 0, 24).rotateZ(Math.PI / 2).translate(x, 3.2, 0), BLACK))],
    pins: () => leads(14),
  }),
  def({
    type: 'potentiometer', name: 'Potentiometer', category: 'Passive', keywords: ['pot', 'variable resistor', 'knob', 'dial'], prefix: 'RV', knowledge: 'potentiometer',
    params: [num('ohms', 'Resistance', 10000, 1, 1e7, 'Ω'), num('turn', 'Knob position', 50, 0, 100, '%')], value: (p) => formatOhms(n(p, 'ohms')),
    build: () => [piece(cylinder(8, 7, 0, 5, 0), 0x3a4146), piece(cylinder(3, 15, 0, 16, 0, 24), SILVER), ...legPieces(3).map((q) => piece(q.geometry.translate(0, 0, 8.5), SILVER))],
    pins: () => header([pin('A', 'passive'), pin('W', 'passive', { note: 'Wiper' }), pin('B', 'passive')], [-PITCH, 0.4, 8.5], [PITCH, 0, 0]),
  }),
  def({
    type: 'led', name: 'LED', category: 'Semiconductors', keywords: ['light', 'light emitting diode', 'l e d'], prefix: 'D', symbol: 'led', knowledge: 'led',
    params: [choice('color', 'Colour', ['Red', 'Green', 'Blue', 'White', 'Yellow', 'Infrared']), num('forward', 'Forward voltage', 2, 1, 4.5, 'V')], value: (p) => s(p, 'color'),
    build: (p) => {
      const color = { Red: 0xd2322b, Green: 0x3fae5a, Blue: 0x3b78d8, White: 0xe9f0f2, Yellow: 0xe3bf2f, Infrared: 0x5b4a6b }[s(p, 'color')] ?? 0xd2322b;
      const dome = Array.from({ length: 7 }, (_, i): [number, number] => [2.5 * Math.cos((i * Math.PI) / 12), 6 + 2.5 * Math.sin((i * Math.PI) / 12)]);
      return [piece(lathe([[0, 0], [2.9, 0], [2.9, 1], [2.5, 1], ...dome], 28).translate(0, 4, 0), color), ...[-1.27, 1.27].map((x) => piece(box(0.5, 4.2, 0.5, x, 2.1, 0), SILVER))];
    },
    pins: () => header([pin('A', 'passive', { note: 'Anode, longer leg, positive' }), pin('K', 'passive', { note: 'Cathode, flat side, negative' })], [-1.27, 0.4, 0], [PITCH, 0, 0]),
  }),
  def({
    type: 'diode', name: 'Diode 1N4007', category: 'Semiconductors', keywords: ['rectifier', '1n4007'], prefix: 'D', symbol: 'diode', knowledge: 'diode', params: [], value: () => '1N4007',
    build: () => [leadWire(12, 1.8), piece(cylinder(1.35, 5.2, 0, 0, 0, 24).rotateZ(Math.PI / 2).translate(0, 1.8, 0), BLACK), piece(cylinder(1.4, 0.9, 0, 0, 0, 24).rotateZ(Math.PI / 2).translate(1.7, 1.8, 0), SILVER)],
    pins: () => header([pin('A', 'passive', { note: 'Anode' }), pin('K', 'passive', { note: 'Cathode, striped end' })], [-6, 0.4, 0], [12, 0, 0]),
  }),
  def({
    type: 'zener', name: 'Zener diode', category: 'Semiconductors', keywords: ['zener', 'voltage reference'], prefix: 'D', symbol: 'zener', knowledge: 'zener',
    params: [num('volts', 'Zener voltage', 5.1, 1.8, 200, 'V')], value: (p) => `${n(p, 'volts')} V`,
    build: () => [leadWire(10, 1.4), piece(cylinder(1, 4, 0, 0, 0, 20).rotateZ(Math.PI / 2).translate(0, 1.4, 0), 0xb5562c), piece(cylinder(1.05, 0.6, 0, 0, 0, 20).rotateZ(Math.PI / 2).translate(1.4, 1.4, 0), BLACK)],
    pins: () => header([pin('A', 'passive'), pin('K', 'passive')], [-5, 0.4, 0], [10, 0, 0]),
  }),
  transistor('npn', 'NPN transistor', 'npn'),
  transistor('pnp', 'PNP transistor', 'pnp'),
  def({
    type: 'mosfet', name: 'MOSFET (N-channel)', category: 'Semiconductors', keywords: ['mosfet', 'irlz44n', '2n7000', 'fet'], prefix: 'Q', symbol: 'nmos', knowledge: 'mosfet',
    params: [choice('variant', 'Part number', ['IRLZ44N', '2N7000'])], value: (p) => s(p, 'variant'),
    build: (p) => (s(p, 'variant') === '2N7000' ? [to92(), ...legPieces()] : to220()),
    pins: (p) => threeLegs((s(p, 'variant') === '2N7000' ? ['S', 'G', 'D'] : ['G', 'D', 'S']).map((t) => pin(t, t === 'G' ? 'control' : 'passive', { note: { G: 'Gate', D: 'Drain', S: 'Source' }[t] }))),
  }),
  def({
    type: 'ic', name: 'IC (DIP package)', category: 'Semiconductors', keywords: ['chip', 'integrated circuit', 'dip', '555', 'timer', 'op amp', 'lm358'], prefix: 'U', knowledge: 'ic',
    params: [choice('variant', 'Part', ['NE555 timer', 'LM358 op-amp', 'Generic']), count('pins', 'Pins (generic)', 8, 4, 40)], value: (p) => s(p, 'variant'),
    build: (p) => {
      const half = icPins(p).length / 2, L = half * PITCH;
      return [piece(box(L, 3.3, 6.4, 0, 2.6, 0), BLACK), piece(cylinder(0.6, 0.1, -L / 2 + 1.4, 4.3, 1.9, 14), 0x5a6266), ...Array.from({ length: half * 2 }, (_, i) => piece(box(0.6, 2.4, 0.4, ((i % half) - (half - 1) / 2) * PITCH, 1.2, i < half ? 3.8 : -3.8), SILVER))];
    },
    pins: (p) => {
      const all = icPins(p), half = all.length / 2, x = -((half - 1) * PITCH) / 2;
      return [...header(all.slice(0, half), [x, 0.4, 3.81], [PITCH, 0, 0]), ...header(all.slice(half), [-x, 0.4, -3.81], [-PITCH, 0, 0], half + 1)];
    },
  }),
  def({
    type: 'button', name: 'Push button', category: 'Controls', keywords: ['tactile', 'push switch'], prefix: 'SW', symbol: 'switch', knowledge: 'switch', params: [choice('state', 'State', ['Open', 'Pressed'])], value: (p) => s(p, 'state'),
    build: () => [piece(box(6, 3.5, 6, 0, 1.75, 0), BLACK), piece(cylinder(1.75, 1.6, 0, 4.3, 0, 24), 0x59636a)], pins: () => leads(6.5),
  }),
  def({
    type: 'switch', name: 'Slide switch', category: 'Controls', keywords: ['toggle', 'on off switch', 'power switch'], prefix: 'SW', symbol: 'switch', knowledge: 'switch', params: [choice('state', 'State', ['Open', 'Closed'])], value: (p) => s(p, 'state'),
    build: (p) => [piece(box(8.6, 4.4, 4.4, 0, 2.2, 0), SILVER), piece(box(2, 3, 2, s(p, 'state') === 'Closed' ? 1.5 : -1.5, 5.6, 0), BLACK)], pins: () => leads(5.08),
  }),
  def({
    type: 'battery', name: 'Battery', category: 'Power', keywords: ['cell', 'li-ion', 'lipo', '18650', '9v', 'aa', 'battery holder'], prefix: 'BT', symbol: 'battery', knowledge: 'battery',
    params: [choice('variant', 'Type', Object.keys(BATTERIES))], value: (p) => `${battery(p).volts} V`,
    build: (p) => battery(p).build(),
    pins: (p) => {
      const { volts, span, axis } = battery(p);
      const specs = [pin('-', 'ground', { note: 'Negative' }), pin('+', 'power-out', { volts, note: 'Positive' })];
      if (s(p, 'variant').startsWith('2')) return header(specs, [29, 5, -8], [0, 0, 16]);
      return axis === 'x' ? header(specs, [-span / 2, 9, 0], [span, 0, 0]) : header(specs, [25, 5, -span / 2], [0, 0, span]);
    },
  }),
  def({
    type: 'tp4056', name: 'TP4056 charger', category: 'Power', keywords: ['charger', 'charging module', 'lithium charger', 'tp 4056'], prefix: 'U', knowledge: 'tp4056', params: [],
    simplification: 'Common module with separate output pads. Boards without a protection chip lack OUT+ and OUT-.',
    build: () => [piece(box(28, T, 17, 0, T / 2, 0), PCB.blue), piece(box(7, 3, 8, -12, T + 1.5, 0), SILVER), piece(box(5, 1.5, 4, 0, T + 0.7, 0), BLACK), ...pads(tpPins)],
    pins: () => tpPins,
  }),
  def({
    type: 'regulator', name: 'Voltage regulator', category: 'Power', keywords: ['ldo', '7805', 'ams1117', 'lm7805', 'voltage regulators'], prefix: 'U', knowledge: 'regulator',
    params: [choice('variant', 'Part number', ['LM7805 (5 V)', 'AMS1117-3.3 (3.3 V)'])], value: (p) => s(p, 'variant').split(' ')[0],
    build: () => to220(),
    simplification: 'Drawn in a TO-220 body. The AMS1117 is normally a smaller surface-mount part.',
    pins: (p) => threeLegs(s(p, 'variant').startsWith('LM')
      ? [pin('IN', 'power-in', { min: 7, max: 25 }), gnd('GND'), pin('OUT', 'power-out', { volts: 5 })]
      : [gnd('GND'), pin('OUT', 'power-out', { volts: 3.3 }), pin('IN', 'power-in', { min: 4.6, max: 12 })]),
  }),
  module({ type: 'dcdc', name: 'DC-DC converter (5 V boost)', category: 'Power', keywords: ['boost', 'buck', 'converter', 'step up', 'mt3608'], w: 36, d: 17, color: PCB.blue, pins: [pin('IN+', 'power-in', { min: 2, max: 24 }), gnd('IN-'), gnd('OUT-'), pin('OUT+', 'power-out', { volts: 5, note: 'Set the output with a meter before connecting anything.' })], extra: () => [piece(box(7, 4, 7, -3, T + 2, -3), BLACK), piece(box(9, 5, 5, 9, T + 2.5, -4), PCB.blue)] }),
  module({ type: 'max30102', name: 'MAX30102 module', category: 'Sensors', keywords: ['max 30102', 'pulse oximeter', 'heart rate sensor', 'spo2', 'oximeter', 'max30102'], w: 20.6, d: 15.5, color: PCB.purple, pins: [pin('VIN', 'power-in', { min: 1.8, max: 5.5, note: 'Range printed on most modules. The bare chip needs 1.8 V.' }), io33('SCL', 'I2C clock'), io33('SDA', 'I2C data'), pin('INT', 'output', { volts: 3.3, note: 'Interrupt, open drain' }), pin('IRD', 'output'), pin('RD', 'output'), gnd('GND')], extra: () => [piece(box(5.6, 1.55, 3.3, 0, T + 0.78, -3), 0x202428), piece(box(1.6, 0.1, 1.6, 1.4, T + 1.6, -3), 0x8a3038)] }),
  module({ type: 'as7341', name: 'AS7341 module', category: 'Sensors', keywords: ['as 7341', 'spectral sensor', 'colour sensor', 'color sensor', 'spectrometer'], w: 25.4, d: 17.8, color: PCB.black, pins: [pin('VIN', 'power-in', { min: 3, max: 5.5, note: 'Breakout with its own regulator. The bare chip needs 1.8 V.' }), pin('3Vo', 'power-out', { volts: 3.3 }), gnd('GND'), io33('SCL'), io33('SDA'), pin('GPIO', 'io', { volts: 3.3, max: 3.6 }), pin('INT', 'output', { volts: 3.3 })], extra: () => [piece(box(3.1, 1, 2, 0, T + 0.5, -2), 0x202428)] }),
  module({ type: 'ultrasonic', name: 'HC-SR04 ultrasonic sensor', category: 'Sensors', keywords: ['ultrasonic', 'distance sensor', 'hc-sr04', 'sonar', 'hcsr04'], w: 45, d: 20, color: PCB.blue, pins: [pin('VCC', 'power-in', { min: 4.5, max: 5.5 }), pin('TRIG', 'input', { max: 5.5 }), pin('ECHO', 'output', { volts: 5 }), gnd('GND')], extra: () => [-13, 13].map((x) => piece(tube(8, 6.5, 12, x, T + 6, -1.5), SILVER)) }),
  module({ type: 'ds18b20', name: 'DS18B20 temperature sensor', category: 'Sensors', keywords: ['temperature sensor', 'thermometer', 'ds18b20'], w: 18, d: 14, color: PCB.black, pins: [gnd('GND'), io33('DQ', 'Needs a pull-up resistor, commonly 4.7 kΩ'), pin('VDD', 'power-in', { min: 3, max: 5.5 })], extra: () => [piece(to92().geometry.translate(0, -3, -2), BLACK)] }),
  module({ type: 'dht22', name: 'DHT22 humidity sensor', category: 'Sensors', keywords: ['humidity sensor', 'dht22', 'dht 22', 'am2302'], w: 15.1, d: 25, color: WHITE, pins: [pin('VCC', 'power-in', { min: 3, max: 5.5 }), pin('DATA', 'io', { max: 5.5 }), pin('NC', 'nc'), gnd('GND')], extra: () => [piece(box(15, 6, 18, 0, T + 3, -3), WHITE), ...Array.from({ length: 5 }, (_, i) => piece(box(11, 0.3, 1, 0, T + 6.1, -9 + i * 3), 0xa9b2b5))] }),
  module({ type: 'bmp280', name: 'BMP280 pressure sensor', category: 'Sensors', keywords: ['pressure sensor', 'barometer', 'bmp280'], w: 15, d: 12, color: PCB.purple, pins: [pin('VCC', 'power-in', { min: 1.71, max: 3.6 }), gnd('GND'), io33('SCL'), io33('SDA'), io33('CSB'), io33('SDO')], extra: () => [piece(box(2.5, 0.95, 2, 0, T + 0.5, -2), SILVER)] }),
  module({ type: 'bh1750', name: 'BH1750 light sensor', category: 'Sensors', keywords: ['light sensor', 'lux', 'ambient light', 'bh1750'], w: 18.5, d: 13.5, color: PCB.blue, pins: [pin('VCC', 'power-in', { min: 3, max: 5 }), gnd('GND'), io33('SCL'), io33('SDA'), io33('ADDR')], extra: () => [piece(box(3, 1, 1.8, 0, T + 0.5, -2), WHITE)] }),
  module({ type: 'pir', name: 'PIR motion sensor', category: 'Sensors', keywords: ['motion sensor', 'pir', 'hc-sr501', 'presence'], w: 32, d: 24, color: PCB.green, pins: [pin('VCC', 'power-in', { min: 4.5, max: 20 }), pin('OUT', 'output', { volts: 3.3 }), gnd('GND')], extra: () => [piece(lathe([[0, 0], ...Array.from({ length: 9 }, (_, i): [number, number] => [11 * Math.cos((i * Math.PI) / 16), 11 * Math.sin((i * Math.PI) / 16)])], 32).translate(0, T, -1), WHITE)] }),
  module({ type: 'oled', name: 'OLED display 0.96 in', category: 'Outputs', keywords: ['display', 'screen', 'ssd1306', 'small display', 'oled'], w: 27, d: 27, color: PCB.blue, pins: [gnd('GND'), pin('VCC', 'power-in', { min: 3.3, max: 5 }), io33('SCL'), io33('SDA')], extra: () => [piece(box(26, 1.4, 16, 0, T + 0.7, -4), BLACK), piece(box(22, 0.1, 11, 0, T + 1.45, -4), 0x0d3c4a)] }),
  module({ type: 'relay', name: 'Relay module', category: 'Outputs', keywords: ['relay'], prefix: 'K', w: 50, d: 26, color: PCB.blue, pins: [pin('VCC', 'power-in', { min: 4.5, max: 5.5 }), gnd('GND'), pin('IN', 'input', { max: 5.5 }), pin('COM', 'passive', { note: 'Switched contact' }), pin('NO', 'passive', { note: 'Closes when active' }), pin('NC', 'passive', { note: 'Opens when active' })], extra: () => [piece(box(19, 15, 15.5, 4, T + 7.5, -3), 0x2b6cb0)] }),
  module({ type: 'servo', name: 'SG90 servo', category: 'Outputs', keywords: ['servo motor', 'sg90', 'micro servo', 'servo'], prefix: 'M', w: 22.8, d: 12.2, color: 0x2f6fb5, pins: [gnd('GND'), pin('V+', 'power-in', { min: 4.5, max: 6 }), pin('SIG', 'input', { max: 5.5 })], extra: () => [piece(box(22.8, 22, 12.2, 0, 11, 0), 0x2f6fb5), piece(box(32.2, 2.5, 12.2, 0, 17, 0), 0x2f6fb5), piece(cylinder(2.4, 5, 5.5, 24.5, 0, 20), WHITE), piece(box(20, 1.5, 5, 9, 27, 0), WHITE)] }),
  def({
    type: 'dc-motor', name: 'DC motor', category: 'Outputs', keywords: ['motor', 'hobby motor', 'dc motor'], prefix: 'M', knowledge: 'dc-motor', params: [num('volts', 'Rated voltage', 6, 1, 48, 'V')], value: (p) => `${n(p, 'volts')} V`,
    build: () => [piece(cylinder(12, 28, 0, 0, 0).rotateZ(Math.PI / 2).translate(0, 12, 0), SILVER), piece(cylinder(1, 10, 0, 0, 0, 16).rotateZ(Math.PI / 2).translate(19, 12, 0), 0x8d979b), piece(cylinder(11, 3).rotateZ(Math.PI / 2).translate(-14.5, 12, 0), WHITE)],
    pins: () => header([pin('+', 'passive'), pin('-', 'passive')], [-16.5, 12, -7], [0, 0, 14]),
  }),
  def({
    type: 'stepper-28byj', name: 'Stepper motor 28BYJ-48', category: 'Outputs', keywords: ['stepper', 'stepper motor', '28byj'], prefix: 'M', knowledge: 'stepper-28byj', params: [],
    build: () => [piece(cylinder(14, 19, 0, 9.5, 0), SILVER), piece(cylinder(2.5, 9, 0, 23, 7.9, 20), 0xb58a3a), piece(box(42, 1, 7, 0, 18.5, 0), SILVER), piece(box(15, 17, 6, 0, 9, -15), 0x2f6fb5)],
    pins: () => header([pin('A', 'passive'), pin('B', 'passive'), pin('C', 'passive'), pin('D', 'passive'), pin('COM', 'power-in', { min: 4.5, max: 5.5 })], [-5.08, 4, -18.5], [PITCH, 0, 0]),
  }),
  def({
    type: 'buzzer', name: 'Buzzer', category: 'Outputs', keywords: ['beeper', 'piezo', 'sounder'], prefix: 'LS', knowledge: 'buzzer', params: [],
    build: () => [piece(tube(6, 1, 9.5, 0, 5.5, 0), BLACK)], pins: () => header([pin('+', 'passive'), pin('-', 'passive')], [-3.8, 0.4, 0], [7.6, 0, 0]),
  }),
  def({
    type: 'led-ring', name: 'LED ring', category: 'Outputs', keywords: ['ring light', 'neopixel', 'ws2812', 'led ring'], prefix: 'D', knowledge: 'led-ring', fixedSize: false,
    params: [count('leds', 'LEDs', 12, 4, 60), len('outer', 'Outer diameter', 50, 15, 300), len('inner', 'Inner diameter', 36, 5, 290)], value: (p) => `${n(p, 'leds')} LEDs`,
    build: (p) => {
      const r = (n(p, 'outer') + n(p, 'inner')) / 4, leds = n(p, 'leds');
      return [piece(tube(n(p, 'outer') / 2, n(p, 'inner') / 2, T, 0, T / 2, 0, 56), PCB.black), ...Array.from({ length: leds }, (_, i) => {
        const a = (i * 2 * Math.PI) / leds;
        return piece(box(4, 1.5, 4).rotateY(-a).translate(Math.cos(a) * r, T + 0.75, Math.sin(a) * r), WHITE);
      })];
    },
    pins: (p) => {
      const r = (n(p, 'outer') + n(p, 'inner')) / 4;
      return header([pin('5V', 'power-in', { min: 4.5, max: 5.5 }), gnd('GND'), pin('DIN', 'input', { max: 5.5 }), pin('DOUT', 'output')], [-3.81, T, r + 1.5], [PITCH, 0, 0]);
    },
  }),
  def({
    type: 'connector', name: 'Pin header', category: 'Passive', keywords: ['connector', 'header', 'terminal', 'jst'], prefix: 'J', knowledge: 'connector', params: [count('pins', 'Pins', 4, 1, 40)], value: (p) => `${n(p, 'pins')} pins`,
    build: (p) => {
      const c = n(p, 'pins');
      return [piece(box(c * PITCH, 2.5, 2.5, 0, 1.25, 0), BLACK), ...Array.from({ length: c }, (_, i) => piece(box(0.64, 8.5, 0.64, (i - (c - 1) / 2) * PITCH, 4.25, 0), GOLD))];
    },
    pins: (p) => header(Array.from({ length: n(p, 'pins') }, (_, i) => pin(String(i + 1), 'passive')), [-((n(p, 'pins') - 1) / 2) * PITCH, 8, 0], [PITCH, 0, 0]),
  }),
];

const tpPins: PinDef[] = [
  ...header([pin('IN+', 'power-in', { min: 4, max: 8, note: '5 V charger input' }), gnd('IN-')], [-12.5, T, -7], [0, 0, 14]),
  ...header([pin('OUT+', 'power-out', { volts: 3.7, note: 'To your circuit' }), pin('B+', 'power-in', { min: 2.5, max: 4.3, note: 'Battery positive' }), gnd('B-'), gnd('OUT-')], [12.5, T, -6.6], [0, 0, 4.4], 3),
];

export const batteryVolts = (params: Params): number => battery(params).volts;
