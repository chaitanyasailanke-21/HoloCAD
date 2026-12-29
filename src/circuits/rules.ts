import type { Entity, Project } from '../core/model';
import { pinsOf } from '../geometry/entityGeometry';
import { partDef } from '../parts/registry';
import { analyse, type Circuit, type Net, type NetPin } from './nets';

export interface Issue {
  readonly severity: 'error' | 'warning' | 'info';
  readonly title: string;
  /** Why it matters and what to do, in plain words. */
  readonly detail: string;
  readonly entities: readonly string[];
  readonly wires: readonly string[];
}

const label = (p: NetPin): string => `${p.entity.name} ${p.pin.name}`;
const active = (p: NetPin): boolean => p.entity.type !== 'breadboard';
const HEAVY = new Set(['dc-motor', 'stepper-28byj', 'servo', 'relay']);

/**
 * Checks connections against the pin data. It finds common mistakes; it cannot prove
 * that a circuit is safe or will work.
 */
export function checkCircuit(project: Project): Issue[] {
  const circuit = analyse(project);
  const issues: Issue[] = [];
  const add = (severity: Issue['severity'], title: string, detail: string, pins: readonly NetPin[], net?: Net): void => {
    issues.push({ severity, title, detail, entities: [...new Set(pins.map((p) => p.entity.id))], wires: net?.wires ?? [] });
  };
  for (const net of circuit.nets) checkNet(net, add);
  for (const entity of circuit.parts) checkPart(entity, circuit, add);
  checkGrounds(circuit, add);
  const rank = { error: 0, warning: 1, info: 2 };
  return issues.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

type Add = (severity: Issue['severity'], title: string, detail: string, pins: readonly NetPin[], net?: Net) => void;

function checkNet(net: Net, add: Add): void {
  const pins = net.pins.filter(active);
  const supplies = pins.filter((p) => p.pin.kind === 'power-out');
  const grounds = pins.filter((p) => p.pin.kind === 'ground');
  if (supplies.length && grounds.length) {
    add('error', 'Short circuit', `${label(supplies[0])} is joined directly to ground at ${label(grounds[0])}. This can cause heat, fire or damage. Remove one of these wires.`, [supplies[0], grounds[0]], net);
    return;
  }
  const volts = net.supply;
  if (new Set(supplies.map((p) => p.pin.volts)).size > 1) {
    add('error', 'Different supplies joined', `${supplies.map((p) => `${label(p)} (${p.pin.volts} V)`).join(' and ')} are connected. They would push current into each other. Keep supplies of different voltage apart.`, supplies, net);
  } else if (new Set(supplies.map((p) => p.entity.id)).size > 1) {
    add('warning', 'Two supplies in parallel', `${supplies.map(label).join(' and ')} feed the same wire. Use one supply, or add protection such as a diode.`, supplies, net);
  }
  if (volts !== null) {
    for (const p of pins) {
      const { kind, min, max } = p.pin;
      if (kind === 'power-in') {
        if (max !== undefined && volts > max) add('error', 'Voltage too high', `${label(p)} accepts up to ${max} V but is fed ${volts} V. Use a regulator or a lower supply.`, [p, ...supplies], net);
        else if (min !== undefined && volts < min) add('warning', 'Voltage too low', `${label(p)} needs at least ${min} V but gets ${volts} V. It may not start or may be unreliable.`, [p, ...supplies], net);
      } else if ((kind === 'io' || kind === 'input' || kind === 'output') && max !== undefined && volts > max) {
        add('error', 'Signal pin over its limit', `${label(p)} accepts up to ${max} V but is joined to ${volts} V.`, [p, ...supplies], net);
      } else if (kind === 'output') {
        add('warning', 'Output joined to a supply', `${label(p)} is an output and is tied to ${volts} V. The two will fight.`, [p, ...supplies], net);
      }
    }
  }
  const outputs = pins.filter((p) => p.pin.kind === 'output');
  if (outputs.length > 1) add('warning', 'Two outputs joined', `${outputs.map(label).join(' and ')} can drive opposite levels at the same time.`, outputs, net);
  if (volts === null) {
    // A 5 V output into a 3.3 V input is the classic sensor mistake.
    for (const driver of pins.filter((p) => (p.pin.kind === 'output' || p.pin.kind === 'io') && (p.pin.volts ?? 0) > 3.6)) {
      const weak = pins.find((p) => p !== driver && p.pin.max !== undefined && p.pin.max < (driver.pin.volts ?? 0));
      if (weak) add('error', 'Logic voltage too high', `${label(driver)} can output ${driver.pin.volts} V, but ${label(weak)} accepts up to ${weak.pin.max} V. Add a voltage divider or a level shifter.`, [driver, weak], net);
    }
  }
  const io = pins.find((p) => p.pin.kind === 'io');
  const heavy = pins.find((p) => HEAVY.has(p.entity.type) && (p.pin.kind === 'passive' || p.pin.kind === 'power-in') && !/^(COM|NO|NC)$/.test(p.pin.name));
  if (io && heavy) add('warning', 'Pin cannot drive this load', `${label(io)} is wired straight to ${heavy.entity.name}. Signal pins supply only a small current. Use a transistor, MOSFET or driver, and a diode across motors and coils.`, [io, heavy], net);
  if (pins.some((p) => /^SCL/.test(p.pin.name)) && pins.some((p) => /^SDA/.test(p.pin.name))) {
    add('error', 'I2C lines swapped', 'A clock pin (SCL) is joined to a data pin (SDA). Connect SCL to SCL and SDA to SDA.', pins.filter((p) => /^(SCL|SDA)/.test(p.pin.name)), net);
  }
  const nc = pins.find((p) => p.pin.kind === 'nc');
  if (nc) add('info', 'Unused pin is wired', `${label(nc)} is marked "not connected" inside the part.`, [nc], net);
  for (const p of pins) {
    if (p.pin.kind === 'io' && p.pin.note?.startsWith('Used by the flash')) add('error', 'Pin used by flash memory', `${label(p)} is used by the board's own memory. Choose another pin.`, [p], net);
    else if (p.pin.kind === 'io' && p.pin.note?.startsWith('Strapping')) add('info', 'Boot pin in use', `${label(p)}: ${p.pin.note} A free pin such as IO25, IO26 or IO27 avoids surprises.`, [p], net);
    if (p.pin.note?.startsWith('Input only') || p.pin.note?.endsWith('Input only.')) {
      if (pins.some((q) => q !== p && (q.pin.kind === 'input' || q.pin.kind === 'control'))) add('warning', 'Input-only pin used as an output', `${label(p)} can only read signals, but the other end expects one to be sent.`, [p], net);
    }
  }
}

function checkPart(entity: Entity, circuit: Circuit, add: Add): void {
  if (entity.type === 'breadboard') return;
  const pins = pinsOf(entity).map((pin): NetPin => ({ entity, pin, key: '' }));
  const wired = pins.filter((p) => circuit.netOf(entity.id, p.pin.name));
  if (wired.length === 0) return;
  const power = pins.filter((p) => p.pin.kind === 'power-in');
  const board = partDef(entity.type)?.category === 'Boards';
  const fed = power.some((p) => circuit.netOf(entity.id, p.pin.name)?.supply != null);
  if (power.length && !fed) {
    if (board) add('info', 'No supply wired to this board', `${entity.name} has no supply in the design. That is fine if you power it by USB.`, [pins[0]]);
    else if (entity.type !== 'tp4056') add('warning', 'Part has no power', `${entity.name} is wired, but nothing feeds ${power.map((p) => p.pin.name).join(' or ')}.`, [power[0]]);
  }
  const grounds = pins.filter((p) => p.pin.kind === 'ground');
  if (grounds.length && !grounds.some((p) => circuit.netOf(entity.id, p.pin.name))) {
    add('warning', 'Ground not connected', `${entity.name} has no ground connection. Every part in a circuit needs a shared ground.`, [grounds[0]]);
  }
  const symbol = partDef(entity.type)?.symbol;
  if (symbol === 'led') checkLed(entity, circuit, add);
  if (symbol === 'nmos' && !circuit.netOf(entity.id, 'G')) add('warning', 'MOSFET gate is floating', `${entity.name} has nothing on its gate, so it may switch on by itself. Drive it from a pin and add a resistor of about 10 kΩ to ground.`, pins);
}

function checkLed(entity: Entity, circuit: Circuit, add: Add): void {
  const me: NetPin = { entity, pin: pinsOf(entity)[0], key: '' };
  const a = circuit.netOf(entity.id, 'A');
  const k = circuit.netOf(entity.id, 'K');
  if (!a || !k) return add('info', 'LED has a loose leg', `${entity.name} needs both legs connected to light up.`, [me]);
  if (a === k) return add('error', 'LED is bypassed', `Both legs of ${entity.name} are on the same wire.`, [me], a);
  if (a.ground && (k.supply !== null || k.pins.some((p) => p.pin.kind === 'io'))) {
    add('warning', 'LED is backwards', `The anode (A, longer leg) of ${entity.name} goes to ground. Swap the two legs.`, [me], a);
  }
  const limited = [a, k].some((net) => net.pins.some((p) => p.entity.type === 'resistor'));
  const driven = [a, k].some((net) => net.supply !== null || net.pins.some((p) => p.pin.kind === 'io' || p.pin.kind === 'output'));
  if (driven && !limited) add('error', 'LED needs a resistor', `Nothing limits the current through ${entity.name}, so the LED or the pin can burn out. Put a resistor in series; 220 Ω to 330 Ω suits most 3.3 V and 5 V circuits.`, [me], a);
}

function checkGrounds(circuit: Circuit, add: Add): void {
  // Two ground wires that meet at the same part count as joined through it.
  const islands: { parts: Set<string>; pin: NetPin }[] = [];
  for (const net of circuit.nets.filter((item) => item.ground)) {
    const pins = net.pins.filter((p) => p.pin.kind === 'ground');
    const parts = new Set(pins.map((p) => p.entity.id));
    const touching = islands.filter((island) => [...parts].some((id) => island.parts.has(id)));
    const merged = { parts: new Set([...parts, ...touching.flatMap((island) => [...island.parts])]), pin: touching[0]?.pin ?? pins[0] };
    for (const island of touching) islands.splice(islands.indexOf(island), 1);
    islands.push(merged);
  }
  if (islands.length < 2) return;
  add('warning', 'Grounds are not joined', `There are ${islands.length} separate grounds: ${islands.map((island) => island.pin.entity.name).join(', ')}. Signals between them have no return path. Join the grounds unless they are isolated on purpose.`, islands.map((island) => island.pin));
}

/** LED series resistor by Ohm's law, rounded up to a standard E12 value. */
export function ledResistor(supply: number, forward: number, milliamps: number): { exact: number; standard: number; watts: number } | null {
  if (supply <= forward || milliamps <= 0) return null;
  const exact = ((supply - forward) / milliamps) * 1000;
  const standard = nextE12(exact);
  return { exact, standard, watts: (supply - forward) ** 2 / standard };
}

export function nextE12(ohms: number): number {
  const steps = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2, 10];
  const decade = 10 ** Math.floor(Math.log10(ohms));
  const step = steps.find((value) => value * decade >= ohms * 0.999) ?? 10;
  return Number((step * decade).toPrecision(3));
}
