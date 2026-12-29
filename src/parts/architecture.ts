import { box, cylinder, extrude, piece, polygon } from '../geometry/shapes';
import { choice, count, len, n, s } from './params';
import type { PartDef } from './types';

const WOOD = 0x9a7048, CLOTH = 0x5a6b75, GLASS = 0x7fc4d8, METAL = 0x8d979b;

function def(part: Omit<PartDef, 'workspaces'>): PartDef {
  return { workspaces: ['architecture'], prefix: 'A', knowledge: 'building', ...part };
}

export const ARCHITECTURE: readonly PartDef[] = [
  def({
    type: 'wall', name: 'Wall', category: 'Building', keywords: ['partition'], material: 'plaster',
    params: [len('length', 'Length', 4000, 50), len('height', 'Height', 2700, 50), len('thickness', 'Thickness', 150, 20, 2000)], axes: { x: 'length', y: 'height', z: 'thickness' },
    // Real openings are cut in geometry/wall.ts, which knows the doors and windows.
    build: (p) => [piece(box(n(p, 'length'), n(p, 'height'), n(p, 'thickness')))],
  }),
  def({
    type: 'door', name: 'Door', category: 'Building', keywords: ['doorway', 'entrance'], material: 'wood',
    params: [len('width', 'Width', 900, 200), len('height', 'Height', 2100, 200), len('offset', 'Distance along wall', 0, -100000), choice('style', 'Style', ['Panel', 'Opening only'])], axes: { x: 'width', y: 'height' },
    build: (p) => {
      const w = n(p, 'width'), h = n(p, 'height'), f = 45, t = 120;
      const frame = [piece(box(f, h, t, -w / 2 + f / 2, 0, 0)), piece(box(f, h, t, w / 2 - f / 2, 0, 0)), piece(box(w - 2 * f, f, t, 0, h / 2 - f / 2, 0))];
      return s(p, 'style') === 'Panel' ? [...frame, piece(box(w - 2 * f, h - f, 40, 0, -f / 2, 0), WOOD), piece(cylinder(14, 90).rotateX(Math.PI / 2).translate(w / 2 - f - 70, -h * 0.03, 0), METAL)] : frame;
    },
  }),
  def({
    type: 'window', name: 'Window', category: 'Building', keywords: ['glazing'], material: 'painted',
    params: [len('width', 'Width', 1200, 200), len('height', 'Height', 1200, 200), len('sill', 'Sill height', 900, 0), len('offset', 'Distance along wall', 0, -100000)], axes: { x: 'width', y: 'height' },
    build: (p) => {
      const w = n(p, 'width'), h = n(p, 'height'), f = 50, t = 90;
      return [
        piece(box(f, h, t, -w / 2 + f / 2, 0, 0)), piece(box(f, h, t, w / 2 - f / 2, 0, 0)), piece(box(w - 2 * f, f, t, 0, h / 2 - f / 2, 0)), piece(box(w - 2 * f, f, t, 0, -h / 2 + f / 2, 0)),
        piece(box(f * 0.7, h - 2 * f, t * 0.6)), piece(box(w - 2 * f, h - 2 * f, 12), GLASS),
      ];
    },
  }),
  def({
    type: 'floor', name: 'Floor slab', category: 'Building', keywords: ['slab', 'floor', 'ceiling'], material: 'concrete',
    params: [len('width', 'Width', 6000, 100), len('depth', 'Depth', 5000, 100), len('thickness', 'Thickness', 200, 10, 2000)], axes: { x: 'width', y: 'thickness', z: 'depth' },
    build: (p) => [piece(box(n(p, 'width'), n(p, 'thickness'), n(p, 'depth')))],
  }),
  def({
    type: 'column', name: 'Column', category: 'Building', keywords: ['pillar', 'post'], material: 'concrete',
    params: [choice('shape', 'Shape', ['Square', 'Round']), len('width', 'Width', 300, 50), len('height', 'Height', 2700, 100)], axes: { x: 'width', y: 'height', z: 'width' },
    build: (p) => [piece(s(p, 'shape') === 'Round' ? cylinder(n(p, 'width') / 2, n(p, 'height')) : box(n(p, 'width'), n(p, 'height'), n(p, 'width')))],
  }),
  def({
    type: 'stairs', name: 'Stairs', category: 'Building', keywords: ['staircase', 'steps'], material: 'concrete',
    params: [len('width', 'Width', 1000, 300), len('rise', 'Total rise', 2900, 100), len('run', 'Total run', 4200, 200), count('steps', 'Steps', 17, 2, 60)], axes: { x: 'run', y: 'rise', z: 'width' },
    build: (p) => {
      const rise = n(p, 'rise'), run = n(p, 'run'), steps = n(p, 'steps'), waist = Math.min(180, rise / 3);
      const points: [number, number][] = [[-run / 2, -rise / 2]];
      for (let i = 0; i < steps; i++) points.push([-run / 2 + (run * i) / steps, -rise / 2 + (rise * (i + 1)) / steps], [-run / 2 + (run * (i + 1)) / steps, -rise / 2 + (rise * (i + 1)) / steps]);
      points.push([run / 2, rise / 2 - rise / steps - waist], [-run / 2 + run / steps + waist, -rise / 2]);
      return [piece(extrude(polygon(points), n(p, 'width')))];
    },
  }),
  def({
    type: 'ramp', name: 'Ramp', category: 'Building', keywords: ['slope', 'incline'], material: 'concrete',
    params: [len('width', 'Width', 1200, 100), len('rise', 'Rise', 300, 10), len('run', 'Run', 3600, 100)], axes: { x: 'run', y: 'rise', z: 'width' },
    build: (p) => {
      const x = n(p, 'run') / 2, y = n(p, 'rise') / 2;
      return [piece(extrude(polygon([[-x, -y], [x, -y], [x, y]]), n(p, 'width')))];
    },
  }),
  def({
    type: 'flat-roof', name: 'Flat roof', category: 'Building', keywords: ['roof', 'flat roof'], material: 'concrete',
    params: [len('width', 'Width', 6600, 100), len('depth', 'Depth', 5600, 100), len('thickness', 'Thickness', 250, 10)], axes: { x: 'width', y: 'thickness', z: 'depth' },
    build: (p) => {
      const w = n(p, 'width'), d = n(p, 'depth'), t = n(p, 'thickness'), k = Math.min(150, w / 8);
      return [piece(box(w, t, d)), ...[-1, 1].flatMap((q) => [piece(box(w, 250, k, 0, t / 2 + 125, q * (d / 2 - k / 2))), piece(box(k, 250, d - 2 * k, q * (w / 2 - k / 2), t / 2 + 125, 0))])];
    },
  }),
  def({
    type: 'gable-roof', name: 'Gable roof', category: 'Building', keywords: ['pitched roof', 'gable', 'sloped roof'], material: 'tile',
    params: [len('width', 'Span', 5600, 200), len('depth', 'Ridge length', 6600, 200), len('height', 'Ridge height', 1800, 50), len('thickness', 'Thickness', 180, 10)], axes: { x: 'depth', y: 'height', z: 'width' },
    build: (p) => {
      const x = n(p, 'width') / 2, h = n(p, 'height'), t = Math.min(n(p, 'thickness'), h * 0.6), slope = Math.hypot(x, h) / x, y = -h / 2;
      return [piece(extrude(polygon([[-x, y], [-x + (t * slope * x) / h, y], [0, y + h - t * slope], [x - (t * slope * x) / h, y], [x, y], [0, y + h]]), n(p, 'depth')).rotateY(Math.PI / 2))];
    },
  }),
  def({
    type: 'table', name: 'Table', category: 'Furniture', keywords: ['desk', 'furniture'], material: 'wood',
    params: [len('width', 'Width', 1600, 200), len('depth', 'Depth', 800, 200), len('height', 'Height', 740, 100)], axes: { x: 'width', y: 'height', z: 'depth' },
    build: (p) => {
      const w = n(p, 'width'), d = n(p, 'depth'), h = n(p, 'height');
      return [piece(box(w, 30, d, 0, h / 2 - 15, 0)), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => piece(box(50, h - 30, 50, a * (w / 2 - 50), -15, b * (d / 2 - 50)))))];
    },
  }),
  def({
    type: 'chair', name: 'Chair', category: 'Furniture', keywords: ['seat', 'furniture'], material: 'wood', params: [len('width', 'Width', 450, 200), len('height', 'Back height', 850, 300)], axes: { y: 'height' },
    build: (p) => {
      const w = n(p, 'width'), h = n(p, 'height'), base = -h / 2;
      return [piece(box(w, 40, w, 0, base + 450, 0), CLOTH), piece(box(w, h - 480, 30, 0, base + 470 + (h - 480) / 2 + 5, -w / 2 + 15)), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => piece(box(35, 430, 35, a * (w / 2 - 25), base + 215, b * (w / 2 - 25)))))];
    },
  }),
  def({
    type: 'sofa', name: 'Sofa', category: 'Furniture', keywords: ['couch', 'furniture'], material: 'wood', params: [len('width', 'Width', 2000, 800), len('depth', 'Depth', 900, 400)], axes: { x: 'width', z: 'depth' },
    build: (p) => {
      const w = n(p, 'width'), d = n(p, 'depth');
      return [piece(box(w, 420, d, 0, -190, 0), CLOTH), piece(box(w - 300, 380, 200, 0, 210, -d / 2 + 100), CLOTH), ...[-1, 1].map((q) => piece(box(150, 220, d, q * (w / 2 - 75), 130, 0), CLOTH))];
    },
  }),
  def({
    type: 'bed', name: 'Bed', category: 'Furniture', keywords: ['furniture', 'mattress'], material: 'wood', params: [len('width', 'Width', 1600, 700), len('depth', 'Length', 2000, 1000)], axes: { x: 'width', z: 'depth' },
    build: (p) => {
      const w = n(p, 'width'), d = n(p, 'depth');
      return [piece(box(w + 60, 300, d + 60, 0, -350, 0)), piece(box(w, 220, d, 0, -90, 0), 0xd5dcde), piece(box(w + 60, 1000, 50, 0, 0, -d / 2 - 55)), ...[-1, 1].map((q) => piece(box(w * 0.4, 100, 350, q * w * 0.24, 70, -d / 2 + 250), 0xf2f5f5))];
    },
  }),
  def({
    type: 'cabinet', name: 'Cabinet', category: 'Furniture', keywords: ['wardrobe', 'cupboard', 'shelf', 'furniture'], material: 'wood', params: [len('width', 'Width', 1000, 200), len('height', 'Height', 2000, 300), len('depth', 'Depth', 600, 200)], axes: { x: 'width', y: 'height', z: 'depth' },
    build: (p) => {
      const w = n(p, 'width'), h = n(p, 'height'), d = n(p, 'depth');
      return [piece(box(w, h, d)), ...[-1, 1].flatMap((q) => [piece(box(w / 2 - 6, h - 40, 18, (q * w) / 4, 0, d / 2 + 9)), piece(box(12, 160, 24, q * 40, 0, d / 2 + 26), METAL)])];
    },
  }),
];
