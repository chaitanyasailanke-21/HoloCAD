import * as THREE from 'three';
import type { Vec3 } from '../core/model';
import { box, cone, cylinder, extrudeUp, holeLayout, lathe, piece, punch, sweep, tube } from '../geometry/shapes';
import { angle, choice, count, flag, len, n, s } from './params';
import type { PartDef, Piece, PortDef } from './types';

/** Air and water treatment equipment. Geometry only: no process performance is implied. */
function def(part: Omit<PartDef, 'workspaces' | 'category'> & { category?: string }): PartDef {
  return { workspaces: ['machine'], category: 'Industrial', material: 'stainless', prefix: 'EQ', knowledge: 'industrial', ...part };
}
const port = (name: string, position: Vec3, direction: Vec3): PortDef => ({ name, position, direction });
const ring = (pipe: number): number => pipe / 2 + Math.max(pipe * 0.28, 12);

function flangeAt(pipe: number, wall: number, thick: number): THREE.BufferGeometry {
  const outer = ring(pipe);
  const shape = new THREE.Shape().absarc(0, 0, outer, 0, Math.PI * 2, false);
  punch(shape, 0, 0, pipe / 2 - wall);
  const bolts = pipe > 200 ? 12 : pipe > 90 ? 8 : 4;
  for (let i = 0; i < bolts; i++) {
    const a = ((i + 0.5) * 2 * Math.PI) / bolts;
    punch(shape, Math.cos(a) * (outer + pipe / 2) / 2, Math.sin(a) * (outer + pipe / 2) / 2, Math.min((outer - pipe / 2) * 0.28, 9));
  }
  return extrudeUp(shape, thick);
}

/** A tank body with a dished top, as a hollow turned shape. */
function vessel(r: number, h: number, t: number): THREE.BufferGeometry {
  const dome = Math.min(r * 0.35, h * 0.2);
  const arc = (radius: number, height: number, base: number): [number, number][] =>
    Array.from({ length: 9 }, (_, i) => [radius * Math.cos((i * Math.PI) / 16), base + height * Math.sin((i * Math.PI) / 16)]);
  return lathe([[0, -h / 2], [r, -h / 2], ...arc(r, dome, h / 2 - dome), ...arc(r - t, dome - t * 0.6, h / 2 - dome).reverse(), [r - t, -h / 2 + t], [0, -h / 2 + t]], 56);
}
const legs = (count: number, radius: number, height: number, top: number, size: number): Piece[] =>
  Array.from({ length: count }, (_, i) => {
    const a = ((i + 0.5) * 2 * Math.PI) / count;
    return piece(box(size, height, size, Math.cos(a) * radius, top - height / 2, Math.sin(a) * radius));
  });
/** A pipe stub pointing along X from the vessel wall. */
const stub = (pipe: number, from: number, to: number, y: number, side: 1 | -1): Piece[] => [
  piece(tube(pipe / 2, pipe / 2 - 3, to - from).rotateZ(Math.PI / 2).translate((side * (from + to)) / 2, y, 0)),
  piece(flangeAt(pipe, 3, 10).rotateZ(Math.PI / 2).translate(side * (to - 5), y, 0)),
];

export const INDUSTRIAL: readonly PartDef[] = [
  def({
    type: 'pipe', name: 'Pipe', keywords: ['vertical pipe', 'horizontal pipe', 'duct', 'line'],
    params: [len('diameter', 'Outer diameter', 114.3), len('wall', 'Wall thickness', 4), len('length', 'Length', 1000), flag('flanges', 'End flanges', false)],
    axes: { y: 'length', x: 'diameter', z: 'diameter' },
    build: (p) => {
      const d = n(p, 'diameter'), L = n(p, 'length'), w = n(p, 'wall');
      return [piece(tube(d / 2, d / 2 - w, L)), ...(p.flanges === true ? [1, -1].map((q) => piece(flangeAt(d, w, 14).translate(0, q * (L / 2 - 7), 0))) : [])];
    },
    ports: (p) => [port('top', [0, n(p, 'length') / 2, 0], [0, 1, 0]), port('bottom', [0, -n(p, 'length') / 2, 0], [0, -1, 0])],
  }),
  def({
    type: 'elbow', name: 'Pipe elbow', keywords: ['bend', 'pipe bend'],
    params: [len('diameter', 'Outer diameter', 114.3), len('wall', 'Wall thickness', 4), len('radius', 'Bend radius', 152), angle('angle', 'Angle', 90, 10, 180)],
    build: (p) => {
      const R = n(p, 'radius'), a = THREE.MathUtils.degToRad(n(p, 'angle'));
      const path = Array.from({ length: 25 }, (_, i) => new THREE.Vector3(R - Math.cos((a * i) / 24) * R, Math.sin((a * i) / 24) * R, 0));
      return [piece(sweep(path, n(p, 'diameter') / 2, n(p, 'diameter') / 2 - n(p, 'wall'), 36))];
    },
    ports: (p) => {
      const R = n(p, 'radius'), a = THREE.MathUtils.degToRad(n(p, 'angle'));
      return [port('start', [0, 0, 0], [0, -1, 0]), port('end', [R - Math.cos(a) * R, Math.sin(a) * R, 0], [Math.sin(a), Math.cos(a), 0])];
    },
  }),
  def({
    type: 'tee', name: 'Pipe tee', keywords: ['t junction', 'branch'],
    params: [len('diameter', 'Outer diameter', 114.3), len('wall', 'Wall thickness', 4), len('length', 'Length', 210)],
    build: (p) => {
      const d = n(p, 'diameter'), w = n(p, 'wall'), L = n(p, 'length');
      return [piece(tube(d / 2, d / 2 - w, L)), piece(tube(d / 2, d / 2 - w, L / 2 - d / 2 + w).rotateZ(Math.PI / 2).translate((L / 2 + d / 2 - w) / 2, 0, 0))];
    },
    simplification: 'The branch meets the run but the run wall is not cut open.',
    ports: (p) => [port('top', [0, n(p, 'length') / 2, 0], [0, 1, 0]), port('bottom', [0, -n(p, 'length') / 2, 0], [0, -1, 0]), port('branch', [n(p, 'length') / 2, 0, 0], [1, 0, 0])],
  }),
  def({
    type: 'flange', name: 'Flange', keywords: ['pipe flange'],
    params: [len('diameter', 'Pipe diameter', 114.3), len('wall', 'Pipe wall', 4), len('thickness', 'Thickness', 18)], axes: { y: 'thickness' },
    build: (p) => [piece(flangeAt(n(p, 'diameter'), n(p, 'wall'), n(p, 'thickness')))],
    ports: (p) => [port('top', [0, n(p, 'thickness') / 2, 0], [0, 1, 0]), port('bottom', [0, -n(p, 'thickness') / 2, 0], [0, -1, 0])],
  }),
  def({
    type: 'valve', name: 'Valve', keywords: ['gate valve', 'ball valve', 'shutoff'], params: [len('diameter', 'Pipe diameter', 114.3), len('length', 'Length', 230)],
    build: (p) => {
      const d = n(p, 'diameter'), L = n(p, 'length');
      return [
        piece(tube(d / 2, d / 2 - 5, L)), piece(tube(d * 0.7, d / 2, L * 0.45)), ...[1, -1].map((q) => piece(flangeAt(d, 5, 14).translate(0, q * (L / 2 - 7), 0))),
        piece(cylinder(d * 0.12, d * 0.9, 0, 0, 0, 24).rotateZ(Math.PI / 2).translate(d * 1.05, 0, 0)), piece(tube(d * 0.5, d * 0.42, 10).rotateZ(Math.PI / 2).translate(d * 1.5, 0, 0), 0xb3392e),
        piece(box(8, d * 0.86, 10, d * 1.5, 0, 0), 0xb3392e), piece(box(8, 10, d * 0.86, d * 1.5, 0, 0), 0xb3392e),
      ];
    },
    ports: (p) => [port('top', [0, n(p, 'length') / 2, 0], [0, 1, 0]), port('bottom', [0, -n(p, 'length') / 2, 0], [0, -1, 0])],
  }),
  def({
    type: 'pump', name: 'Centrifugal pump', keywords: ['pump', 'water pump'], params: [len('size', 'Casing diameter', 260), len('diameter', 'Pipe diameter', 88.9)],
    build: (p) => {
      const D = n(p, 'size'), d = n(p, 'diameter'), y = D * 0.62;
      const X = (g: THREE.BufferGeometry, x: number): Piece => piece(g.rotateZ(Math.PI / 2).translate(x, y, 0));
      return [
        X(cylinder(D / 2, D * 0.32), 0), X(tube(d / 2, d / 2 - 4, D * 0.3), -D * 0.3), X(flangeAt(d, 4, 14), -D * 0.43),
        piece(tube(d / 2, d / 2 - 4, D * 0.35, 0, y + D * 0.6, 0)), piece(flangeAt(d, 4, 14).translate(0, y + D * 0.75, 0)),
        X(cylinder(D * 0.13, D * 0.3), D * 0.3), piece(cylinder(D * 0.3, D * 0.75).rotateZ(Math.PI / 2).translate(D * 0.82, y, 0), 0x2f5f86), piece(box(D * 1.7, D * 0.12, D * 0.8, D * 0.42, D * 0.06, 0), 0x4a5358),
        piece(box(D * 0.4, D * 0.22, D * 0.4, D * 0.82, D * 0.22, 0), 0x4a5358), piece(box(D * 0.2, D * 0.1, D * 0.4, 0, D * 0.15, 0), 0x4a5358),
      ];
    },
    ports: (p) => {
      const D = n(p, 'size');
      return [port('inlet', [-D * 0.43 - 7, D * 0.62, 0], [-1, 0, 0]), port('outlet', [0, D * 1.37 + 7, 0], [0, 1, 0])];
    },
  }),
  def({
    type: 'dosing-pump', name: 'Dosing unit', keywords: ['dosing pump', 'metering pump', 'chemical dosing'], params: [len('size', 'Body height', 220), len('diameter', 'Tube diameter', 12)],
    build: (p) => {
      const H = n(p, 'size'), d = n(p, 'diameter');
      return [piece(box(H * 0.55, H, H * 0.6, 0, H / 2, 0), 0x2f5f86), piece(box(H * 0.4, H * 0.3, 3, 0, H * 0.72, H * 0.3 + 1.5), 0x10191e), piece(cylinder(H * 0.18, H * 0.14).rotateX(Math.PI / 2).translate(0, H * 0.3, H * 0.37), 0xdfe5e7), piece(tube(d / 2, d / 3, H * 0.3, 0, H * 0.3 + H * 0.3, H * 0.4)), piece(tube(d / 2, d / 3, H * 0.2, 0, H * 0.11, H * 0.4))];
    },
    ports: (p) => [port('outlet', [0, n(p, 'size') * 0.75, n(p, 'size') * 0.4], [0, 1, 0])],
  }),
  def({
    type: 'tank', name: 'Tank', keywords: ['vessel', 'water tank', 'storage tank', 'reservoir'],
    params: [len('diameter', 'Diameter', 800), len('height', 'Shell height', 1200), len('wall', 'Wall thickness', 5), len('legs', 'Leg height', 300, 0), len('outlet', 'Outlet pipe', 88.9)],
    axes: { x: 'diameter', y: 'height', z: 'diameter' },
    build: (p) => {
      const r = n(p, 'diameter') / 2, h = n(p, 'height'), L = n(p, 'legs');
      return [piece(vessel(r, h, n(p, 'wall'))), ...(L > 0 ? legs(4, r * 0.82, L, -h / 2, r * 0.13) : []), ...stub(n(p, 'outlet'), r - 4, r + 120, -h / 2 + n(p, 'outlet'), 1)];
    },
    ports: (p) => [port('outlet', [n(p, 'diameter') / 2 + 120, -n(p, 'height') / 2 + n(p, 'outlet'), 0], [1, 0, 0]), port('top', [0, n(p, 'height') / 2, 0], [0, 1, 0])],
  }),
  def({
    type: 'chamber', name: 'Treatment chamber', keywords: ['vertical treatment chamber', 'column', 'scrubber', 'reactor', 'tower'],
    params: [
      len('diameter', 'Diameter', 900), len('height', 'Shell height', 2200), len('wall', 'Wall thickness', 6), len('inlet', 'Inlet pipe', 219.1), len('inletHeight', 'Inlet height', 450),
      len('outlet', 'Outlet pipe', 219.1), len('outletHeight', 'Outlet height', 1850), len('legs', 'Leg height', 400, 0), count('supports', 'Support legs', 4, 3, 8),
    ],
    axes: { x: 'diameter', y: 'height', z: 'diameter' },
    build: (p) => {
      const r = n(p, 'diameter') / 2, h = n(p, 'height'), L = n(p, 'legs');
      return [
        piece(vessel(r, h, n(p, 'wall'))), ...(L > 0 ? legs(n(p, 'supports'), r * 0.85, L, -h / 2, r * 0.12) : []),
        ...stub(n(p, 'inlet'), r - 6, r + 160, -h / 2 + n(p, 'inletHeight'), -1), ...stub(n(p, 'outlet'), r - 6, r + 160, -h / 2 + n(p, 'outletHeight'), 1),
      ];
    },
    simplification: 'Nozzle openings are not cut through the shell.',
    ports: (p) => {
      const x = n(p, 'diameter') / 2 + 160, base = -n(p, 'height') / 2;
      return [port('inlet', [-x, base + n(p, 'inletHeight'), 0], [-1, 0, 0]), port('outlet', [x, base + n(p, 'outletHeight'), 0], [1, 0, 0]), port('top', [0, n(p, 'height') / 2, 0], [0, 1, 0])];
    },
  }),
  def({
    type: 'filter', name: 'Filter housing', keywords: ['cartridge filter', 'filter'], params: [len('diameter', 'Diameter', 220), len('height', 'Height', 620), len('pipe', 'Pipe diameter', 60.3)],
    axes: { x: 'diameter', y: 'height', z: 'diameter' },
    build: (p) => {
      const r = n(p, 'diameter') / 2, h = n(p, 'height'), d = n(p, 'pipe');
      return [piece(vessel(r, h * 0.8, 4).rotateX(Math.PI).translate(0, -h * 0.1, 0)), piece(cylinder(r * 1.12, h * 0.16, 0, h * 0.38, 0)), ...stub(d, r, r + 70, h * 0.38, 1), ...stub(d, r, r + 70, h * 0.38, -1)];
    },
    ports: (p) => {
      const x = n(p, 'diameter') / 2 + 70, y = n(p, 'height') * 0.38;
      return [port('inlet', [-x, y, 0], [-1, 0, 0]), port('outlet', [x, y, 0], [1, 0, 0])];
    },
  }),
  def({
    type: 'nozzle', name: 'Spray nozzle', keywords: ['nozzle', 'sprayer'], params: [len('diameter', 'Thread diameter', 21), len('length', 'Length', 60)], axes: { y: 'length' },
    build: (p) => {
      const r = n(p, 'diameter') / 2, L = n(p, 'length');
      return [piece(lathe([[r * 0.6, L / 2], [r, L / 2], [r, 0], [r * 1.5, 0], [r * 1.5, -L * 0.2], [r * 0.9, -L / 2], [r * 0.25, -L / 2], [r * 0.6, -L * 0.2]]), 0xb58a3a)];
    },
    ports: (p) => [port('inlet', [0, n(p, 'length') / 2, 0], [0, 1, 0])],
  }),
  def({
    type: 'fan', name: 'Fan', keywords: ['blower', 'axial fan', 'ventilator'], params: [len('diameter', 'Diameter', 400), len('depth', 'Depth', 160), count('blades', 'Blades', 6, 3, 14)],
    build: (p) => {
      const r = n(p, 'diameter') / 2, d = n(p, 'depth'), b = n(p, 'blades');
      return [piece(tube(r, r * 0.94, d)), piece(cylinder(r * 0.22, d * 0.7), 0x2f5f86), ...Array.from({ length: b }, (_, i) => piece(box(r * 0.72, 4, r * 0.28).rotateX(0.5).translate(r * 0.57, 0, 0).rotateY((i * 2 * Math.PI) / b), 0x9aa5ab)), piece(box(r * 1.9, 8, 10, 0, -d * 0.4, 0)), piece(box(10, 8, r * 1.9, 0, -d * 0.4, 0))];
    },
    ports: (p) => [port('top', [0, n(p, 'depth') / 2, 0], [0, 1, 0]), port('bottom', [0, -n(p, 'depth') / 2, 0], [0, -1, 0])],
  }),
  def({
    type: 'platform', name: 'Access platform', keywords: ['platform', 'walkway', 'catwalk'], params: [len('width', 'Width', 2000), len('depth', 'Depth', 900), len('height', 'Deck height', 1200), len('rail', 'Rail height', 1000, 0)], axes: { x: 'width', y: 'height', z: 'depth' },
    build: (p) => {
      const w = n(p, 'width'), d = n(p, 'depth'), h = n(p, 'height'), rail = n(p, 'rail'), b = 50;
      const deck = holeLayout(4, w, d, b / 2).flatMap(([x, z]) => [piece(box(b, h, b, x, h / 2, z)), ...(rail > 0 ? [piece(box(35, rail, 35, x, h + 30 + rail / 2, z), 0xd0a62e)] : [])]);
      const bars = rail > 0 ? [1, 0.5].flatMap((f) => [piece(box(w, 35, 35, 0, h + 30 + rail * f - 17, -d / 2 + b / 2), 0xd0a62e), ...[-1, 1].map((q) => piece(box(35, 35, d - b, q * (w / 2 - b / 2), h + 30 + rail * f - 17, 0), 0xd0a62e))]) : [];
      return [piece(box(w, 30, d, 0, h + 15, 0)), ...deck, ...bars];
    },
  }),
  def({
    type: 'control-panel', name: 'Control panel', keywords: ['electrical enclosure', 'cabinet', 'switchgear', 'plc panel'], material: 'painted', params: [len('width', 'Width', 600), len('height', 'Height', 800), len('depth', 'Depth', 250)], axes: { x: 'width', y: 'height', z: 'depth' },
    build: (p) => {
      const w = n(p, 'width'), h = n(p, 'height'), d = n(p, 'depth');
      return [
        piece(box(w, h, d)), piece(box(w * 0.94, h * 0.95, 4, 0, 0, d / 2 + 2)), piece(box(w * 0.45, h * 0.22, 4, 0, h * 0.25, d / 2 + 6), 0x0e2a33),
        ...[0x3fae5a, 0xb3392e, 0xd0a62e].map((c, i) => piece(cylinder(w * 0.03, 12, 0, 0, 0, 24).rotateX(Math.PI / 2).translate((i - 1) * w * 0.14, 0, d / 2 + 9), c)), piece(box(10, h * 0.12, 14, w * 0.4, 0, d / 2 + 10), 0x2a3034),
      ];
    },
  }),
  def({
    type: 'support', name: 'Pipe support', keywords: ['pipe bracket', 'support', 'saddle'], params: [len('diameter', 'Pipe diameter', 114.3), len('height', 'Height', 400), choice('base', 'Base', ['Round', 'Square'])],
    build: (p) => {
      const d = n(p, 'diameter'), h = n(p, 'height');
      return [piece(cylinder(d * 0.18, h - d / 2, 0, (h - d / 2) / 2, 0)), piece(s(p, 'base') === 'Round' ? cone(d * 0.7, d * 0.7, 10).translate(0, 5, 0) : box(d * 1.3, 10, d * 1.3, 0, 5, 0)), piece(tube(d / 2 + 6, d / 2, 40).rotateX(Math.PI / 2).translate(0, h, 0))];
    },
  }),
];
