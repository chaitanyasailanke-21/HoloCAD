import type { Project, Vec3, WorkspaceId } from '../core/model';
import { Builder } from './builder';

const RED = '#e2574c', BLACK = '#8fa9b3', BLUE = '#5aa2ff', GREEN = '#5ec27a', YELLOW = '#e3bf2f';

export interface Template { readonly id: string; readonly name: string; readonly summary: string; readonly workspace: WorkspaceId; readonly build: () => Project }

function redsense(): Project {
  const b = Builder.fresh('REDSENSE prototype', 'electronics');
  const dims = 'User-defined size. Measure your own parts before making this.';
  b.add('enclosure', 'Enclosure', { width: 150, height: 52, depth: 110, wall: 2.5, lid: true, lidGap: 40, opening: 26, cable: 10, standoff: 5, inset: 9, holeDiameter: 2.5 }, [0, 26, 0], { notes: dims });
  const esp = b.add('esp32-devkit', 'ESP32 controller', {}, [-38, 7.5, -32]);
  const cam = b.add('esp32-cam', 'ESP32-CAM', {}, [52, 7.5, -26]);
  const battery = b.add('battery', 'Battery cell', { variant: '18650 Li-ion (3.7 V)' }, [-35, 2.5, 40]);
  const charger = b.add('tp4056', 'Charger', {}, [52, 7.5, 40]);
  const boost = b.add('dcdc', '5 V converter', {}, [45, 7.5, 14]);
  const pulse = b.add('max30102', 'MAX30102 sensor', {}, [0, 36, 0]);
  const colour = b.add('as7341', 'AS7341 sensor', {}, [0, 29, 22]);
  const ring = b.add('led-ring', 'LED ring', { leds: 12, outer: 50, inner: 38 }, [0, 42, 0], { notes: dims });
  const lamp = b.add('led', 'White light', { color: 'White', forward: 3 }, [26, 28, 0]);
  const fet = b.add('mosfet', 'Light switch', { variant: 'IRLZ44N' }, [-20, 7.5, 5]);
  const lampR = b.add('resistor', 'Light resistor', { ohms: 100 }, [6, 7.5, -8]);
  const gateR = b.add('resistor', 'Gate resistor', { ohms: 100 }, [-45, 7.5, 2]);
  const pullR = b.add('resistor', 'Gate pull-down', { ohms: 10000 }, [-45, 7.5, 12]);
  const dataR = b.add('resistor', 'Data resistor', { ohms: 330 }, [-45, 7.5, 21]);
  b.add('plate', 'Finger rest', { width: 46, depth: 70, thickness: 8, corner: 8, holes: 1, holeDiameter: 16, inset: 12 }, [0, 98, 0], { material: 'abs', notes: dims });
  b.add('bracket', 'Sensor bracket', { width: 24, height: 22, depth: 18, thickness: 2, holes: 2, holeDiameter: 2.6, inset: 5 }, [0, 18, -20], { material: 'abs', notes: dims });
  b.add('tube', 'Optical shield', { diameter: 24, wall: 2, height: 8 }, [0, 47, 0], { material: 'abs', notes: dims });

  b.wire(battery, '+', charger, 'B+', RED); b.wire(battery, '-', charger, 'B-', BLACK);
  b.wire(charger, 'OUT+', boost, 'IN+', RED); b.wire(charger, 'OUT-', boost, 'IN-', BLACK);
  b.wire(boost, 'OUT+', esp, '5V', RED); b.wire(boost, 'OUT-', esp, 'GND', BLACK);
  b.wire(boost, 'OUT+', cam, '5V', RED); b.wire(boost, 'OUT-', cam, 'GND', BLACK);
  b.wire(boost, 'OUT+', ring, '5V', RED); b.wire(boost, 'OUT-', ring, 'GND', BLACK);
  b.wire(esp, '3V3', pulse, 'VIN', RED); b.wire(esp, 'GND2', pulse, 'GND', BLACK);
  b.wire(esp, 'IO21', pulse, 'SDA', BLUE); b.wire(esp, 'IO22', pulse, 'SCL', GREEN); b.wire(esp, 'IO19', pulse, 'INT', YELLOW);
  b.wire(esp, '3V3', colour, 'VIN', RED); b.wire(esp, 'GND2', colour, 'GND', BLACK);
  b.wire(esp, 'IO21', colour, 'SDA', BLUE); b.wire(esp, 'IO22', colour, 'SCL', GREEN);
  b.wire(esp, 'IO16', cam, 'U0T', YELLOW); b.wire(esp, 'IO17', cam, 'U0R', YELLOW);
  b.wire(esp, 'IO26', dataR, '1', YELLOW); b.wire(dataR, '2', ring, 'DIN', YELLOW);
  b.wire(boost, 'OUT+', lampR, '1', RED); b.wire(lampR, '2', lamp, 'A', RED);
  b.wire(lamp, 'K', fet, 'D', BLACK); b.wire(fet, 'S', esp, 'GND3', BLACK);
  b.wire(esp, 'IO25', gateR, '1', YELLOW); b.wire(gateR, '2', fet, 'G', YELLOW);
  b.wire(fet, 'G', pullR, '1', YELLOW); b.wire(pullR, '2', esp, 'GND3', BLACK);
  b.run({ type: 'SET_PROJECT', patch: { notes: 'Research prototype hardware layout. It is not a medical device, has no clinical validation and gives no diagnosis. Sizes marked "user-defined" are placeholders for your own measurements. Check every module against its own label before wiring, and use a protected lithium cell.' } });
  return { ...b.project, template: 'redsense' };
}

function neutrix(): Project {
  const b = Builder.fresh('NEUTRIX plant', 'machine');
  const pipe = { diameter: 88.9, wall: 4 };
  const tank = b.add('tank', 'Feed tank', { diameter: 900, height: 1300, legs: 221.1, outlet: 88.9 }, [-3000, 221.1 + 650, 0]);
  const out = b.join('pipe', 'Tank line', { ...pipe, length: 400, flanges: true }, 'top', tank, 'outlet');
  const valve = b.join('valve', 'Shut-off valve', { diameter: 88.9, length: 230 }, 'top', out, 'bottom');
  const suction = b.join('pipe', 'Suction pipe', { ...pipe, length: 300, flanges: true }, 'top', valve, 'bottom');
  // The pump inlet height equals the tank outlet height: 0.62 x casing size.
  const pump = b.join('pump', 'Feed pump', { size: 500, diameter: 88.9 }, 'inlet', suction, 'bottom');
  const riser = b.join('pipe', 'Riser pipe', { ...pipe, length: 256, flanges: true }, 'bottom', pump, 'outlet');
  const bend = b.join('elbow', 'Riser elbow', { ...pipe, radius: 152 }, 'start', riser, 'top');
  const run = b.join('pipe', 'Filter line', { ...pipe, length: 500, flanges: true }, 'top', bend, 'end');
  const filter = b.join('filter', 'Cartridge filter', { diameter: 260, height: 760, pipe: 88.9 }, 'inlet', run, 'bottom');
  const feed = b.join('pipe', 'Chamber feed', { ...pipe, length: 500, flanges: true }, 'top', filter, 'outlet');
  const chamber = b.join('chamber', 'Treatment chamber', { diameter: 1000, height: 2400, inlet: 88.9, outlet: 219.1, inletHeight: 700, outletHeight: 1900, legs: 400, supports: 4 }, 'inlet', feed, 'bottom');
  const discharge = b.join('pipe', 'Discharge pipe', { diameter: 219.1, wall: 6, length: 600, flanges: true }, 'top', chamber, 'outlet');
  b.join('fan', 'Exhaust fan', { diameter: 420, depth: 180, blades: 7 }, 'bottom', discharge, 'bottom');
  const at = (id: string): Vec3 => b.project.entities.find((entity) => entity.id === id)!.position;
  const [fx, fy, fz] = at(filter);
  b.add('frame', 'Filter stand', { width: 420, height: Math.max(200, fy - 380), depth: 420, section: 40 }, [fx, Math.max(200, fy - 380) / 2, fz]);
  const [cx] = at(chamber);
  b.add('platform', 'Access platform', { width: 1600, depth: 800, height: 1200, rail: 1000 }, [cx, 0, -1050]);
  b.add('control-panel', 'Control panel', { width: 700, height: 1000, depth: 250 }, [cx - 1400, 900, -1100]);
  b.add('dosing-pump', 'Dosing unit', { size: 260 }, [cx - 1350, 0, 650]);
  b.add('tank', 'Dosing tank', { diameter: 420, height: 520, legs: 0, outlet: 42.4 }, [cx - 1900, 260, 650]);
  b.add('nozzle', 'Spray nozzle', { diameter: 33, length: 90 }, [cx, at(chamber)[1] + 700, 0]);
  b.run({ type: 'SET_PROJECT', patch: { notes: 'Concept layout for air or water treatment equipment. Shapes, sizes and connections only. No treatment performance, flow, pressure or safety claim is made.' } });
  return { ...b.project, template: 'neutrix' };
}

export interface BuildingPlan { width: number; depth: number; storeys: number; height: number; roof: 'flat' | 'gable' | 'none'; divided: boolean }

/** A simple rectangular building with real rooms, a front door, windows, stairs and a roof. */
export function addBuilding(b: Builder, plan: BuildingPlan, at: Vec3 = [0, 0, 0]): void {
  const { width: w, depth: d, storeys, height: h } = plan;
  const t = 200, slab = 200, [ox, , oz] = at;
  const level = h + slab;
  const floors = Array.from({ length: storeys }, (_, i) => ({ name: i === 0 ? 'Ground floor' : `Floor ${i}`, elevation: i * level }));
  if (storeys > b.project.floors.length) b.run({ type: 'SET_PROJECT', patch: { floors } });
  for (let i = 0; i < storeys; i++) {
    const y = i * level + h / 2;
    const extra = { floor: i };
    const label = storeys > 1 ? ` ${i + 1}` : '';
    b.add('floor', `Floor slab${label}`, { width: w + t, depth: d + t, thickness: slab }, [ox, i * level - slab / 2, oz], extra);
    const wall = (name: string, length: number, x: number, z: number, turn: number): string =>
      b.add('wall', `${name}${label}`, { length, height: h, thickness: t }, [ox + x, y, oz + z], { ...extra, rotation: [0, turn, 0] });
    const front = wall('Front wall', w, 0, d / 2, 0);
    const back = wall('Back wall', w, 0, -d / 2, 0);
    const left = wall('Left wall', d, -w / 2, 0, 90);
    const right = wall('Right wall', d, w / 2, 0, 90);
    const sill = Math.min(900, h * 0.35);
    const opening = (type: 'door' | 'window', name: string, host: string, offset: number, width: number): string =>
      b.add(type, `${name}${label}`, type === 'door' ? { width, height: Math.min(2100, h - 200), offset } : { width, height: Math.min(1200, h - sill - 300), sill, offset }, [0, 0, 0], { ...extra, host });
    if (i === 0) opening('door', 'Front door', front, 0, 1000);
    else opening('window', 'Middle window', front, 0, Math.min(1200, w * 0.2));
    if (w >= 4500) for (const q of [-1, 1]) opening('window', q < 0 ? 'Front window left' : 'Front window right', front, q * w * 0.32, Math.min(1200, w * 0.2));
    opening('window', 'Back window', back, w * 0.22, Math.min(1500, w * 0.25));
    opening('window', 'Left window', left, 0, Math.min(1200, d * 0.3));
    opening('window', 'Right window', right, 0, Math.min(1200, d * 0.3));
    if (plan.divided && w > 4000) opening('door', 'Inner door', wall('Dividing wall', d, w * 0.12, 0, 90), -d * 0.2, 850);
    if (i < storeys - 1) {
      const run = Math.min(d - 1200, level * 1.45);
      b.add('stairs', `Stairs${label}`, { width: Math.min(950, w * 0.18), rise: level, run, steps: Math.max(3, Math.round(level / 175)) }, [ox - w / 2 + t / 2 + Math.min(950, w * 0.18) / 2 + 20, i * level + level / 2, oz], { ...extra, rotation: [0, 90, 0] });
    }
  }
  const top = storeys * level - slab;
  if (plan.roof === 'flat') b.add('flat-roof', 'Flat roof', { width: w + 600, depth: d + 600, thickness: 250 }, [ox, top + 125, oz], { floor: storeys - 1 });
  if (plan.roof === 'gable') {
    const rise = d * 0.32;
    b.add('gable-roof', 'Gable roof', { width: d + 1000, depth: w + 800, height: rise, thickness: 180 }, [ox, top + rise / 2 - 60, oz], { floor: storeys - 1 });
  }
}

function house(): Project {
  const b = Builder.fresh('Two-storey house', 'architecture');
  addBuilding(b, { width: 8000, depth: 6000, storeys: 2, height: 2700, roof: 'gable', divided: true });
  b.add('table', 'Dining table', {}, [2600, 370, -1200]);
  b.add('chair', 'Chair', {}, [2600, 425, -2000]);
  b.add('chair', 'Chair', {}, [2600, 425, -400], { rotation: [0, 180, 0] });
  b.add('sofa', 'Sofa', {}, [-800, 400, -2300]);
  b.add('bed', 'Bed', {}, [2500, 2900 + 500, -1500], { floor: 1 });
  b.run({ type: 'SET_PROJECT', patch: { units: 'm', notes: 'Visual concept only. It has not been checked for structure, fire safety or building rules. The slab above the stairs has no opening yet.' } });
  return { ...b.project, template: 'house' };
}

function blink(): Project {
  const b = Builder.fresh('First LED circuit', 'electronics');
  const esp = b.add('esp32-devkit', 'ESP32 DevKitC', {}, [-10, 0, 0]);
  const r = b.add('resistor', 'Resistor', { ohms: 220 }, [38, 0, -6]);
  const led = b.add('led', 'LED', { color: 'Red', forward: 2 }, [38, 0, 14]);
  b.wire(esp, 'IO25', r, '1', YELLOW); b.wire(r, '2', led, 'A', YELLOW); b.wire(led, 'K', esp, 'GND', BLACK);
  return { ...b.project, template: 'blink' };
}

function gears(): Project {
  const b = Builder.fresh('Gear drive', 'machine');
  // Centre distance = module x (teeth A + teeth B) / 2.
  const small = 16, large = 32, module = 2, distance = (module * (small + large)) / 2;
  b.add('plate', 'Base plate', { width: 160, depth: 90, thickness: 8, holes: 4, holeDiameter: 6.6, inset: 10 }, [0, 4, 0]);
  b.add('gear', 'Pinion', { module, teeth: small, thickness: 12, bore: 5 }, [-distance / 2 - 8, 26, 0]);
  b.add('gear', 'Wheel gear', { module, teeth: large, thickness: 12, bore: 8 }, [distance / 2 - 8, 26, 0], { rotation: [0, 180 / large, 0] });
  b.add('shaft', 'Output shaft', { diameter: 8, length: 60 }, [distance / 2 - 8, 34, 0], { rotation: [0, 0, 90] });
  b.add('bearing', 'Bearing', { size: '608' }, [distance / 2 - 8, 11.5, 0]);
  b.add('motor', 'Motor', { size: 'NEMA 17', length: 40 }, [-distance / 2 - 8, 60, 0], { rotation: [180, 0, 0] });
  return { ...b.project, template: 'gears' };
}

export const TEMPLATES: readonly Template[] = [
  { id: 'redsense', name: 'REDSENSE prototype', summary: 'Optical sensing hardware: boards, sensors, wiring, enclosure', workspace: 'electronics', build: redsense },
  { id: 'neutrix', name: 'NEUTRIX plant', summary: 'Air or water treatment: tank, pump, filter, chamber, pipes', workspace: 'machine', build: neutrix },
  { id: 'house', name: 'Two-storey house', summary: 'Walls, doors, windows, stairs, roof and furniture', workspace: 'architecture', build: house },
  { id: 'gears', name: 'Gear drive', summary: 'Two meshing gears, motor, shaft and bearing', workspace: 'machine', build: gears },
  { id: 'blink', name: 'First LED circuit', summary: 'ESP32, resistor and LED, ready to simulate', workspace: 'electronics', build: blink },
];
