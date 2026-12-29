import * as THREE from 'three';
import {
  box, cone, cylinder, extrude, extrudeUp, holeLayout, lathe, piece, polygon, punch, rectangle, regular, roundedBox,
  sphere, sweep, torus, tube,
} from '../geometry/shapes';
import { angle, choice, count, flag, len, n, num, s } from './params';
import type { PartDef } from './types';
import { parsePoints } from './outline';
import { BEARINGS, METRIC, type MetricSize } from './standards';

const SIZES = Object.keys(METRIC) as MetricSize[];
const metric = (size: string) => METRIC[size as MetricSize] ?? METRIC.M6;

function def(part: Omit<PartDef, 'workspaces'> & { workspaces?: PartDef['workspaces'] }): PartDef {
  return { workspaces: ['machine'], material: 'steel', prefix: 'M', ...part };
}

/** Involute spur gear outline. */
function gearShape(module: number, teeth: number, bore: number): THREE.Shape {
  const pressure = THREE.MathUtils.degToRad(20);
  const pitch = (module * teeth) / 2;
  const base = pitch * Math.cos(pressure);
  const outer = pitch + module;
  const root = Math.max(pitch - 1.25 * module, bore / 2 + module * 0.5);
  const involute = (radius: number): number => {
    const t = Math.sqrt(Math.max((radius / base) ** 2 - 1, 0));
    return t - Math.atan(t);
  };
  const half = Math.PI / (2 * teeth) + involute(pitch);
  const start = Math.max(base, root);
  const flank = Array.from({ length: 7 }, (_, i) => start + ((outer - start) * i) / 6);
  const points: [number, number][] = [];
  const put = (radius: number, a: number): void => void points.push([Math.cos(a) * radius, Math.sin(a) * radius]);
  for (let tooth = 0; tooth < teeth; tooth++) {
    const center = (tooth * 2 * Math.PI) / teeth;
    if (root < start) put(root, center - half);
    for (const r of flank) put(r, center - half + involute(r));
    for (const r of [...flank].reverse()) put(r, center + half - involute(r));
    if (root < start) put(root, center + half);
  }
  const shape = polygon(points);
  punch(shape, 0, 0, bore / 2);
  return shape;
}

function beamShape(section: string, w: number, h: number, t: number): THREE.Shape {
  const x = w / 2;
  const y = h / 2;
  if (section === 'I-beam') {
    const web = t / 2;
    return polygon([[-x, -y], [x, -y], [x, -y + t], [web, -y + t], [web, y - t], [x, y - t], [x, y], [-x, y], [-x, y - t], [-web, y - t], [-web, -y + t], [-x, -y + t]]);
  }
  if (section === 'Angle') return polygon([[-x, -y], [x, -y], [x, -y + t], [-x + t, -y + t], [-x + t, y], [-x, y]]);
  const shape = rectangle(w, h);
  if (section === 'Hollow') {
    const i = Math.max(x - t, 0.1);
    const j = Math.max(y - t, 0.1);
    shape.holes.push(new THREE.Path([[-i, -j], [-i, j], [i, j], [i, -j]].map(([a, b]) => new THREE.Vector2(a, b))));
  }
  return shape;
}

export const MACHINE: readonly PartDef[] = [
  def({
    type: 'box', name: 'Box', category: 'Shapes', keywords: ['cube', 'block', 'cuboid', 'object'], material: 'aluminium',
    workspaces: ['machine', 'electronics', 'architecture'],
    params: [len('width', 'Width', 100), len('height', 'Height', 100), len('depth', 'Depth', 100), len('fillet', 'Edge radius', 0, 0, 1000)],
    axes: { x: 'width', y: 'height', z: 'depth' },
    build: (p) => [piece(roundedBox(n(p, 'width'), n(p, 'height'), n(p, 'depth'), n(p, 'fillet')))],
  }),
  def({
    type: 'cylinder', name: 'Cylinder', category: 'Shapes', keywords: ['rod', 'disc', 'disk', 'round'], material: 'aluminium',
    workspaces: ['machine', 'electronics', 'architecture'],
    params: [len('diameter', 'Diameter', 60), len('height', 'Height', 100)], axes: { x: 'diameter', y: 'height', z: 'diameter' },
    build: (p) => [piece(cylinder(n(p, 'diameter') / 2, n(p, 'height'), 0, 0, 0, 64))],
  }),
  def({
    type: 'sphere', name: 'Sphere', category: 'Shapes', keywords: ['ball'], material: 'aluminium',
    params: [len('diameter', 'Diameter', 80)], axes: { x: 'diameter', y: 'diameter', z: 'diameter' },
    build: (p) => [piece(sphere(n(p, 'diameter') / 2))],
  }),
  def({
    type: 'cone', name: 'Cone', category: 'Shapes', keywords: ['taper', 'frustum'], material: 'aluminium',
    params: [len('diameter', 'Bottom diameter', 80), len('top', 'Top diameter', 0, 0), len('height', 'Height', 100)],
    axes: { x: 'diameter', y: 'height', z: 'diameter' },
    build: (p) => [piece(cone(n(p, 'diameter') / 2, n(p, 'top') / 2, n(p, 'height'), 64))],
  }),
  def({
    type: 'tube', name: 'Tube', category: 'Shapes', keywords: ['hollow cylinder', 'sleeve', 'bush'],
    params: [len('diameter', 'Outer diameter', 60), len('wall', 'Wall thickness', 5), len('height', 'Length', 100)],
    axes: { x: 'diameter', y: 'height', z: 'diameter' },
    build: (p) => [piece(tube(n(p, 'diameter') / 2, n(p, 'diameter') / 2 - n(p, 'wall'), n(p, 'height')))],
  }),
  def({
    type: 'torus', name: 'Torus', category: 'Shapes', keywords: ['ring', 'donut', 'o-ring'], material: 'rubber',
    params: [len('diameter', 'Ring diameter', 80), len('section', 'Section diameter', 12)], axes: { x: 'diameter', z: 'diameter' },
    build: (p) => [piece(torus(n(p, 'diameter') / 2, n(p, 'section') / 2))],
  }),
  def({
    type: 'polygon', name: 'Prism', category: 'Shapes', keywords: ['polygon', 'hexagon', 'triangle', 'extrusion', 'custom polygon'], material: 'aluminium',
    params: [count('sides', 'Sides', 6, 3, 24), len('diameter', 'Corner diameter', 80), len('height', 'Height', 40)],
    axes: { x: 'diameter', y: 'height', z: 'diameter' },
    build: (p) => [piece(extrudeUp(regular(n(p, 'sides'), n(p, 'diameter') / 2), n(p, 'height')))],
  }),
  def({
    type: 'profile', name: 'Drawn shape', category: 'Shapes', keywords: ['sketch', 'extrude', 'revolve', 'outline', 'custom', 'lathe'], material: 'aluminium',
    params: [
      { key: 'points', label: 'Corners (x,y)', kind: 'text', default: '0,0 60,0 60,20 20,20 20,50 0,50' },
      choice('make', 'Make by', ['Extrude', 'Revolve']), len('height', 'Extrude height', 20), len('radius', 'Revolve hole radius', 0, 0),
    ],
    axes: { y: 'height' },
    build: (p) => {
      const points = parsePoints(s(p, 'points')) ?? [[0, 0], [10, 0], [0, 10]];
      const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (s(p, 'make') === 'Revolve') return [piece(lathe(points.map(([x, y]) => [x - x0 + n(p, 'radius'), y - (y0 + y1) / 2] as const), 64))];
      return [piece(extrudeUp(polygon(points.map(([x, y]) => [x - (x0 + x1) / 2, y - (y0 + y1) / 2] as const)), n(p, 'height')))];
    },
  }),
  def({
    type: 'plate', name: 'Plate', category: 'Structure', keywords: ['sheet', 'panel', 'mounting plate'], material: 'aluminium',
    params: [
      len('width', 'Width', 160), len('depth', 'Depth', 100), len('thickness', 'Thickness', 6), len('corner', 'Corner radius', 6, 0),
      count('holes', 'Holes', 0, 0, 40), len('holeDiameter', 'Hole diameter', 6.6), len('inset', 'Hole inset', 12),
    ],
    axes: { x: 'width', y: 'thickness', z: 'depth' },
    build: (p) => {
      const shape = rectangle(n(p, 'width'), n(p, 'depth'), n(p, 'corner'));
      for (const [x, y] of holeLayout(n(p, 'holes'), n(p, 'width'), n(p, 'depth'), n(p, 'inset'))) punch(shape, x, y, n(p, 'holeDiameter') / 2);
      return [piece(extrudeUp(shape, n(p, 'thickness')))];
    },
  }),
  def({
    type: 'beam', name: 'Beam', category: 'Structure', keywords: ['i-beam', 'section', 'profile', 'girder', 'square tube', 'structural'],
    workspaces: ['machine', 'architecture'],
    params: [
      choice('section', 'Section', ['I-beam', 'Hollow', 'Angle', 'Solid']), len('length', 'Length', 400), len('width', 'Width', 50),
      len('height', 'Height', 80), len('thickness', 'Thickness', 6),
    ],
    axes: { x: 'length', y: 'height', z: 'width' },
    build: (p) => [piece(extrude(beamShape(s(p, 'section'), n(p, 'width'), n(p, 'height'), n(p, 'thickness')), n(p, 'length')).rotateY(Math.PI / 2))],
  }),
  def({
    type: 'frame', name: 'Frame', category: 'Structure', keywords: ['rectangular frame', 'mounting frame', 'support frame', 'chassis', 'skid'], material: 'aluminium',
    params: [len('width', 'Width', 400), len('height', 'Height', 300), len('depth', 'Depth', 300), len('section', 'Bar size', 30)],
    axes: { x: 'width', y: 'height', z: 'depth' },
    build: (p) => {
      const w = n(p, 'width'), h = n(p, 'height'), d = n(p, 'depth'), b = n(p, 'section');
      const x = (w - b) / 2, y = (h - b) / 2, z = (d - b) / 2;
      const parts = [];
      for (const a of [-1, 1]) for (const c of [-1, 1]) {
        parts.push(piece(box(b, h, b, a * x, 0, c * z)));
        parts.push(piece(box(w - 2 * b, b, b, 0, a * y, c * z)));
        parts.push(piece(box(b, b, d - 2 * b, a * x, c * y, 0)));
      }
      return parts;
    },
  }),
  def({
    type: 'bracket', name: 'Mounting bracket', category: 'Structure', keywords: ['angle bracket', 'l bracket', 'support bracket', 'sensor mount', 'mount'], material: 'aluminium',
    workspaces: ['machine', 'electronics'],
    params: [
      len('width', 'Width', 40), len('height', 'Height', 40), len('depth', 'Depth', 30), len('thickness', 'Thickness', 3),
      count('holes', 'Holes per side', 2, 0, 12), len('holeDiameter', 'Hole diameter', 3.4), len('inset', 'Hole inset', 7),
    ],
    axes: { x: 'width', y: 'height', z: 'depth' },
    build: (p) => {
      const w = n(p, 'width'), h = n(p, 'height'), d = n(p, 'depth'), t = n(p, 'thickness');
      const leg = (size: number): THREE.Shape => {
        const shape = rectangle(w, size);
        for (const [x, y] of holeLayout(n(p, 'holes'), w, size, n(p, 'inset'))) punch(shape, x, y, n(p, 'holeDiameter') / 2);
        return shape;
      };
      return [
        piece(extrudeUp(leg(d), t).translate(0, -h / 2 + t / 2, 0)),
        piece(extrude(leg(h - t), t).translate(0, t / 2, -d / 2 + t / 2)),
      ];
    },
  }),
  def({
    type: 'enclosure', name: 'Enclosure', category: 'Structure', keywords: ['case', 'housing', 'box case', 'battery compartment', 'project box'], material: 'abs',
    workspaces: ['machine', 'electronics'],
    params: [
      len('width', 'Outside width', 100), len('height', 'Outside height', 40), len('depth', 'Outside depth', 70), len('wall', 'Wall thickness', 2),
      flag('lid', 'Lid', true), len('lidGap', 'Lift lid by', 0, 0, 1000), len('opening', 'Round opening in lid', 0, 0, 1000),
      len('cable', 'Cable hole', 8, 0, 100), len('standoff', 'Standoff height', 5, 0, 100), len('inset', 'Standoff inset', 8),
      len('holeDiameter', 'Screw hole', 2.5, 0),
    ],
    axes: { x: 'width', y: 'height', z: 'depth' },
    build: (p) => {
      const w = n(p, 'width'), h = n(p, 'height'), d = n(p, 'depth'), t = n(p, 'wall');
      const lid = p.lid === true;
      const sideHeight = h - t - (lid ? t : 0);
      const y = -h / 2 + t + sideHeight / 2;
      const front = rectangle(w, sideHeight);
      punch(front, 0, 0, Math.min(n(p, 'cable') / 2, sideHeight / 2 - 0.5));
      const pieces = [
        piece(box(w, t, d, 0, -h / 2 + t / 2, 0)),
        piece(extrude(front, t).translate(0, y, -d / 2 + t / 2)),
        piece(box(w, sideHeight, t, 0, y, d / 2 - t / 2)),
        piece(box(t, sideHeight, d - 2 * t, -w / 2 + t / 2, y, 0)),
        piece(box(t, sideHeight, d - 2 * t, w / 2 - t / 2, y, 0)),
      ];
      const post = n(p, 'standoff');
      const hole = n(p, 'holeDiameter') / 2;
      if (post > 0) {
        for (const [x, z] of holeLayout(4, w, d, n(p, 'inset'))) pieces.push(piece(tube(hole + 1.5, hole, post, x, -h / 2 + t + post / 2, z, 20)));
      }
      if (lid) {
        const top = rectangle(w, d);
        punch(top, 0, 0, Math.min(n(p, 'opening') / 2, w / 2 - t, d / 2 - t));
        pieces.push(piece(extrudeUp(top, t).translate(0, h / 2 - t / 2 + n(p, 'lidGap'), 0)));
      }
      return pieces;
    },
  }),
  def({
    type: 'bolt', name: 'Hex bolt', category: 'Fasteners', keywords: ['screw', 'fastener'], knowledge: 'iso-hex-fasteners', fixedSize: true,
    params: [choice('size', 'Thread size', SIZES, 'M8'), len('length', 'Length', 40, 2, 500)],
    simplification: 'The thread is drawn as a smooth shank.',
    build: (p) => {
      const m = metric(s(p, 'size'));
      const L = n(p, 'length');
      return [
        piece(extrudeUp(regular(6, m.flats / Math.sqrt(3)), m.head).translate(0, L / 2 + m.head / 2, 0)),
        piece(cylinder(m.d / 2, L, 0, 0, 0, 28)),
      ];
    },
  }),
  def({
    type: 'nut', name: 'Hex nut', category: 'Fasteners', keywords: ['fastener'], knowledge: 'iso-hex-fasteners', fixedSize: true,
    params: [choice('size', 'Thread size', SIZES, 'M8')], simplification: 'The thread is drawn as a smooth hole.',
    build: (p) => {
      const m = metric(s(p, 'size'));
      const shape = regular(6, m.flats / Math.sqrt(3));
      punch(shape, 0, 0, m.d / 2);
      return [piece(extrudeUp(shape, m.nut))];
    },
  }),
  def({
    type: 'washer', name: 'Washer', category: 'Fasteners', keywords: ['fastener', 'shim'], knowledge: 'iso-washers', fixedSize: true,
    params: [choice('size', 'For thread', SIZES, 'M8')],
    build: (p) => {
      const m = metric(s(p, 'size'));
      return [piece(tube(m.washerOuter / 2, m.washerInner / 2, m.washerThick))];
    },
  }),
  def({
    type: 'bearing', name: 'Ball bearing', category: 'Motion', keywords: ['608', '6000', '6200', 'deep groove'], knowledge: 'ball-bearings', fixedSize: true,
    params: [choice('size', 'Bearing number', Object.keys(BEARINGS), '608')],
    build: (p) => {
      const [bore, outside, width] = BEARINGS[s(p, 'size')] ?? BEARINGS['608'];
      const r1 = bore / 2, r2 = outside / 2, ring = (r2 - r1) * 0.28, mid = (r1 + r2) / 2, ball = (r2 - r1) * 0.24;
      const balls = Math.min(Math.floor((Math.PI * mid) / (ball * 1.25)), 12);
      return [
        piece(tube(r1 + ring, r1, width)), piece(tube(r2, r2 - ring, width)),
        ...Array.from({ length: balls }, (_, i) => {
          const a = (i * 2 * Math.PI) / balls;
          return piece(new THREE.SphereGeometry(ball, 14, 10).toNonIndexed().deleteAttribute('uv').translate(Math.cos(a) * mid, 0, Math.sin(a) * mid));
        }),
      ];
    },
  }),
  def({
    type: 'shaft', name: 'Shaft', category: 'Motion', keywords: ['axle', 'spindle'],
    params: [len('diameter', 'Diameter', 8), len('length', 'Length', 150)], axes: { x: 'length', y: 'diameter', z: 'diameter' },
    build: (p) => {
      const r = n(p, 'diameter') / 2, h = n(p, 'length') / 2, c = Math.min(r * 0.2, 1);
      return [piece(lathe([[0, -h], [r - c, -h], [r, -h + c], [r, h - c], [r - c, h], [0, h]]).rotateZ(Math.PI / 2))];
    },
  }),
  def({
    type: 'gear', name: 'Spur gear', category: 'Motion', keywords: ['cog', 'involute'], knowledge: 'spur-gears',
    params: [num('module', 'Module', 2, 0.3, 50), count('teeth', 'Teeth', 24, 8, 200), len('thickness', 'Face width', 12), len('bore', 'Bore', 8, 0)],
    axes: { y: 'thickness' },
    build: (p) => [piece(extrudeUp(gearShape(n(p, 'module'), n(p, 'teeth'), n(p, 'bore')), n(p, 'thickness')))],
  }),
  def({
    type: 'pulley', name: 'Pulley', category: 'Motion', keywords: ['belt wheel', 'v-belt'], material: 'aluminium',
    params: [len('diameter', 'Diameter', 60), len('width', 'Width', 16), len('groove', 'Groove depth', 6), len('bore', 'Bore', 8)],
    axes: { x: 'diameter', y: 'width', z: 'diameter' },
    build: (p) => {
      const r = n(p, 'diameter') / 2, h = n(p, 'width') / 2, g = Math.min(n(p, 'groove'), r - n(p, 'bore') / 2 - 1), b = n(p, 'bore') / 2;
      return [piece(lathe([[b, -h], [r, -h], [r, -h * 0.7], [r - g, -h * 0.2], [r - g, h * 0.2], [r, h * 0.7], [r, h], [b, h]]))];
    },
  }),
  def({
    type: 'wheel', name: 'Wheel', category: 'Motion', keywords: ['tyre', 'tire', 'caster'],
    params: [len('diameter', 'Diameter', 100), len('width', 'Width', 30), len('bore', 'Bore', 8)], axes: { x: 'diameter', y: 'width', z: 'diameter' },
    build: (p) => {
      const r = n(p, 'diameter') / 2, w = n(p, 'width'), h = w / 2, c = Math.min(h * 0.5, r * 0.12);
      return [
        piece(lathe([[r * 0.7, -h], [r - c, -h], [r, -h + c], [r, h - c], [r - c, h], [r * 0.7, h]]), 0x1c1f22),
        piece(tube(r * 0.7, r * 0.55, w * 0.9)), piece(tube(r * 0.55, r * 0.22, w * 0.3)), piece(tube(r * 0.22, n(p, 'bore') / 2, w)),
      ];
    },
  }),
  def({
    type: 'spring', name: 'Compression spring', category: 'Motion', keywords: ['coil', 'helical'], material: 'spring-steel', knowledge: 'springs',
    params: [len('diameter', 'Outer diameter', 20), len('wire', 'Wire diameter', 2), len('height', 'Free length', 50), num('turns', 'Turns', 8, 1, 60)],
    axes: { x: 'diameter', y: 'height', z: 'diameter' },
    build: (p) => {
      const wire = n(p, 'wire'), r = (n(p, 'diameter') - wire) / 2, h = n(p, 'height') - wire, turns = n(p, 'turns');
      const steps = Math.ceil(turns * 22);
      const path = Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps, a = t * turns * 2 * Math.PI;
        return new THREE.Vector3(Math.cos(a) * r, (t - 0.5) * h, Math.sin(a) * r);
      });
      return [piece(sweep(path, wire / 2, 0, 10))];
    },
  }),
  def({
    type: 'motor', name: 'Stepper motor', category: 'Motion', keywords: ['nema', 'nema 17', 'nema17', 'motor', 'electric motor'], fixedSize: true, knowledge: 'nema-motors',
    params: [choice('size', 'Frame', ['NEMA 14', 'NEMA 17', 'NEMA 23'], 'NEMA 17'), len('length', 'Body length', 40, 10, 200)],
    build: (p) => {
      const spec = { 'NEMA 14': [35.2, 26, 22, 5, 24], 'NEMA 17': [42.3, 31, 22, 5, 24], 'NEMA 23': [56.4, 47.14, 38.1, 6.35, 21] }[s(p, 'size')] ?? [42.3, 31, 22, 5, 24];
      const [size, holes, boss, shaft, out] = spec;
      const L = n(p, 'length');
      const plate = rectangle(size, size, 3);
      for (const [x, y] of holeLayout(4, holes, holes, 0)) punch(plate, x, y, size > 50 ? 2.5 : 1.5);
      return [
        piece(extrudeUp(rectangle(size, size, 5), L - 8).translate(0, -4, 0), 0x24282c),
        piece(extrudeUp(plate, 8).translate(0, L / 2 - 4, 0), 0xb9bec2),
        piece(cylinder(boss / 2, 2, 0, L / 2 + 1, 0), 0xb9bec2), piece(cylinder(shaft / 2, out, 0, L / 2 + out / 2, 0, 20), 0xd7dadd),
      ];
    },
  }),
  def({
    type: 'piston', name: 'Piston', category: 'Motion', keywords: ['engine', 'cylinder piston'], material: 'aluminium',
    params: [len('diameter', 'Diameter', 60), len('height', 'Height', 55), len('pin', 'Pin diameter', 16), len('rod', 'Rod length', 110)],
    axes: { x: 'diameter', y: 'height', z: 'diameter' },
    build: (p) => {
      const r = n(p, 'diameter') / 2, h = n(p, 'height'), t = r * 0.16, top = h * 0.3, g = r * 0.05;
      const profile: [number, number][] = [[0, h / 2], [r, h / 2]];
      for (let i = 0; i < 3; i++) {
        const y = h / 2 - h * 0.07 * (i + 1);
        profile.push([r, y], [r - g, y], [r - g, y - h * 0.025], [r, y - h * 0.025]);
      }
      profile.push([r, -h / 2], [r - t, -h / 2], [r - t, h / 2 - top], [0, h / 2 - top]);
      const rod = n(p, 'rod'), pin = n(p, 'pin') / 2;
      return [
        piece(lathe(profile, 56)), piece(cylinder(pin, r * 1.9, 0, 0, 0, 28).rotateZ(Math.PI / 2), 0xc9ced2),
        piece(tube(pin * 1.6, pin, r * 0.6).rotateZ(Math.PI / 2), 0x7f888e),
        piece(box(r * 0.3, rod - pin * 3.4, pin * 1.4, 0, -rod / 2, 0), 0x7f888e),
        piece(tube(pin * 2, pin * 1.3, r * 0.6).rotateZ(Math.PI / 2).translate(0, -rod, 0), 0x7f888e),
      ];
    },
  }),
  def({
    type: 'coupling', name: 'Shaft coupling', category: 'Motion', keywords: ['coupler'], material: 'aluminium',
    params: [len('diameter', 'Outer diameter', 25), len('length', 'Length', 30), len('boreA', 'Bore A', 5), len('boreB', 'Bore B', 8)],
    axes: { x: 'diameter', y: 'length', z: 'diameter' },
    build: (p) => {
      const r = n(p, 'diameter') / 2, h = n(p, 'length') / 2;
      return [piece(lathe([[n(p, 'boreA') / 2, -h], [r, -h], [r, h], [n(p, 'boreB') / 2, h], [n(p, 'boreB') / 2, 0], [n(p, 'boreA') / 2, 0]]))];
    },
  }),
  def({
    type: 'hinge', name: 'Hinge', category: 'Motion', keywords: ['pivot'],
    params: [len('length', 'Length', 60), len('leaf', 'Leaf width', 25), len('thickness', 'Thickness', 2), angle('open', 'Opening angle', 180, 0, 270)],
    build: (p) => {
      const L = n(p, 'length'), w = n(p, 'leaf'), t = n(p, 'thickness'), r = t * 1.6;
      const knuckle = L / 5;
      const leaf = (): THREE.BufferGeometry => {
        const shape = polygon([[r * 0.8, -L / 2], [r + w, -L / 2], [r + w, L / 2], [r * 0.8, L / 2]]);
        for (const y of [-L / 4, L / 4]) punch(shape, r + w / 2, y, Math.min(t, w / 6));
        return extrudeUp(shape, t);
      };
      return [
        piece(leaf()), piece(leaf().rotateZ(THREE.MathUtils.degToRad(n(p, 'open')))),
        ...Array.from({ length: 5 }, (_, i) => piece(tube(r, r * 0.5, knuckle * 0.96).rotateX(Math.PI / 2).translate(0, 0, (i - 2) * knuckle))),
        piece(cylinder(r * 0.5, L, 0, 0, 0, 16).rotateX(Math.PI / 2)),
      ];
    },
  }),
];
