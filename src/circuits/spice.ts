import type { Entity, Project } from '../core/model';
import { partDef } from '../parts/registry';
import { batteryVolts } from '../parts/electronics';
import { analyse } from './nets';

/** Generic device models. They show how a circuit behaves, not one maker's exact part. */
const MODELS = [
  '.model DGEN D(IS=7.02767n RS=0.0341512 N=1.80803)',
  '.model QN NPN(IS=1e-14 BF=200 VAF=100)', '.model QP PNP(IS=1e-14 BF=200 VAF=100)',
  '.model MIRLZ NMOS(LEVEL=1 VTO=1.6 KP=50)', '.model M2N NMOS(LEVEL=1 VTO=2.1 KP=0.32)',
];

export interface Netlist {
  readonly text: string;
  /** Node number for each net name. */
  readonly nodes: ReadonlyMap<string, string>;
  /** Parts whose current is measured, by element name in lower case. */
  readonly probes: ReadonlyMap<string, string>;
  readonly assumptions: readonly string[];
  readonly skipped: readonly string[];
}

/** Writes a SPICE netlist from the wires. Throws a plain message when it cannot. */
export function toSpice(project: Project, pinsHigh = true): Netlist {
  const circuit = analyse(project);
  if (circuit.nets.length === 0) throw new Error('There are no wires to simulate yet.');
  const reference = circuit.nets.find((net) => net.ground);
  if (!reference) throw new Error('The circuit has no ground. Connect a battery negative or a board ground.');
  const nodes = new Map<string, string>();
  circuit.nets.forEach((net, i) => nodes.set(net.name, net === reference ? '0' : `n${i + 1}`));
  const lines: string[] = [];
  const probes = new Map<string, string>();
  const assumptions: string[] = [];
  const skipped: string[] = [];
  let loose = 0;

  const node = (entity: Entity, pin: string): string => {
    const net = circuit.netOf(entity.id, pin);
    return net ? nodes.get(net.name)! : `x${++loose}`;
  };
  const probe = (entity: Entity, ref: string, from: string): string => {
    const inner = `p${ref}`.toLowerCase();
    lines.push(`Vm${ref} ${from} ${inner} 0`);
    probes.set(`i(vm${ref})`.toLowerCase(), entity.id);
    return inner;
  };

  for (const entity of circuit.parts) {
    const def = partDef(entity.type)!;
    const ref = circuit.refs.get(entity.id)!;
    const used = circuit.nets.some((net) => net.pins.some((p) => p.entity.id === entity.id));
    if (!used || entity.type === 'breadboard') continue;
    const p = entity.params;
    const two = (a: string, b: string): [string, string] => [probe(entity, ref, node(entity, a)), node(entity, b)];
    switch (def.symbol) {
      case 'resistor': lines.push(`R${ref} ${two('1', '2').join(' ')} ${p.ohms}`); break;
      case 'capacitor': {
        const pins = p.kind === 'Electrolytic' ? ['+', '-'] : ['1', '2'];
        lines.push(`C${ref} ${two(pins[0], pins[1]).join(' ')} ${p.uf}u`);
        break;
      }
      case 'inductor': lines.push(`L${ref} ${two('1', '2').join(' ')} ${p.uh}u`); break;
      case 'diode': lines.push(`D${ref} ${two('A', 'K').join(' ')} DGEN`); break;
      case 'zener': lines.push(`.model DZ${ref} D(IS=1n RS=2 BV=${p.volts} IBV=5m)`, `D${ref} ${two('A', 'K').join(' ')} DZ${ref}`); break;
      case 'led': {
        // Choose the saturation current that gives the entered forward voltage at 10 mA.
        const is = 0.01 / Math.exp((Number(p.forward) - 0.02) / (2 * 0.025852));
        lines.push(`.model DL${ref} D(IS=${is.toExponential(4)} N=2 RS=2)`, `D${ref} ${two('A', 'K').join(' ')} DL${ref}`);
        break;
      }
      case 'battery': {
        const inner = `b${ref}`.toLowerCase();
        lines.push(`V${ref} ${inner} ${node(entity, '-')} DC ${batteryVolts(p)}`, `R${ref}i ${inner} ${node(entity, '+')} 0.1`);
        probes.set(`i(v${ref})`.toLowerCase(), entity.id);
        break;
      }
      case 'npn': case 'pnp':
        lines.push(`Q${ref} ${probe(entity, ref, node(entity, 'C'))} ${node(entity, 'B')} ${node(entity, 'E')} ${def.symbol === 'npn' ? 'QN' : 'QP'}`); break;
      case 'nmos': {
        const s = node(entity, 'S');
        lines.push(`M${ref} ${probe(entity, ref, node(entity, 'D'))} ${node(entity, 'G')} ${s} ${s} ${p.variant === '2N7000' ? 'M2N' : 'MIRLZ'}`);
        break;
      }
      case 'switch': lines.push(`R${ref} ${two('1', '2').join(' ')} ${p.state === 'Open' ? '1e9' : '0.05'}`); break;
      default:
        if (entity.type === 'potentiometer') {
          const total = Number(p.ohms);
          const part = Math.min(0.999, Math.max(0.001, Number(p.turn) / 100));
          const w = node(entity, 'W');
          lines.push(`R${ref}a ${probe(entity, ref, node(entity, 'A'))} ${w} ${total * part}`, `R${ref}b ${w} ${node(entity, 'B')} ${total * (1 - part)}`);
        } else if (def.category === 'Boards') addBoard(entity, ref);
        else skipped.push(entity.name);
    }
  }

  /** A board is modelled only by its supply pins and by outputs that drive the circuit. */
  function addBoard(entity: Entity, ref: string): void {
    const seen = new Set<string>();
    for (const net of circuit.nets) {
      for (const { entity: owner, pin } of net.pins) {
        if (owner.id !== entity.id || seen.has(net.name) || !net.wires.length || net === reference) continue;
        const usb = pin.kind === 'power-in' && pin.name.startsWith('5V') && net.supply === null;
        const fed = net.pins.some((p) => p.entity.id !== entity.id && p.pin.kind === 'power-out');
        const name = `${ref}_${pin.name}`.replace(/\W/g, '');
        if (pin.kind === 'ground') lines.push(`R${name} ${nodes.get(net.name)} 0 0.001`);
        else if ((pin.kind === 'power-out' && !fed) || usb) {
          lines.push(`V${name} ${nodes.get(net.name)} 0 DC ${pin.volts}`);
          assumptions.push(`${entity.name} supplies a steady ${pin.volts} V at ${pin.name}${usb ? ' from USB' : ''}.`);
        } else if (pin.kind === 'io') {
          const volts = pinsHigh ? (pin.volts ?? 0) : 0;
          lines.push(`V${name} g${name} 0 DC ${volts}`, `R${name} g${name} ${nodes.get(net.name)} 30`);
          assumptions.push(`${entity.name} pin ${pin.name} is switched ${pinsHigh ? `on (${volts} V)` : 'off (0 V)'}, with an estimated 30 Ω inside the pin.`);
        } else continue;
        seen.add(net.name);
      }
    }
  }

  if (!lines.some((line) => /^V(?!m)/.test(line))) throw new Error('Nothing supplies power. Add a battery or wire a board supply pin.');
  // A tiny leak to ground keeps loose nodes solvable.
  for (const id of nodes.values()) if (id !== '0') lines.push(`Rleak_${id} ${id} 0 1e12`);
  const text = ['* HoloCAD circuit', ...lines, ...MODELS, '.op', '.end'].join('\n');
  return { text, nodes, probes, assumptions, skipped };
}

export interface SimulationResult {
  /** Voltage of each net against ground. */
  readonly volts: ReadonlyMap<string, number>;
  /** Current through each part, in milliamps. */
  readonly milliamps: ReadonlyMap<string, number>;
  readonly netlist: Netlist;
}

type Engine = { start(): Promise<void>; setNetList(text: string): void; runSim(): Promise<{ data: { name: string; values: unknown[] }[] }>; getError(): string[] };
let engine: Promise<Engine> | null = null;

/** Runs the real ngspice engine, on this computer, for the steady state of the circuit. */
export async function simulate(project: Project, pinsHigh = true): Promise<SimulationResult> {
  const netlist = toSpice(project, pinsHigh);
  engine ??= import('eecircuit-engine').then(async ({ Simulation }) => {
    const created = new Simulation() as unknown as Engine;
    await created.start();
    return created;
  });
  engine.catch(() => (engine = null));
  const sim = await engine;
  sim.setNetList(netlist.text);
  const result = await sim.runSim();
  const errors = sim.getError().filter((line) => /error|singular|fatal/i.test(line));
  const read = new Map(result?.data?.map((item) => [item.name.toLowerCase(), firstNumber(item.values)]));
  if (errors.length || read.size === 0) throw new Error(`The simulator could not solve this circuit. ${errors[0] ?? ''}`.trim());
  const volts = new Map<string, number>();
  for (const [name, id] of netlist.nodes) volts.set(name, id === '0' ? 0 : (read.get(`v(${id})`) ?? read.get(id) ?? NaN));
  const milliamps = new Map<string, number>();
  for (const [name, entity] of netlist.probes) {
    const amps = read.get(name) ?? read.get(`${name.slice(2, -1)}#branch`);
    if (amps !== undefined) milliamps.set(entity, amps * 1000);
  }
  return { volts, milliamps, netlist };
}

function firstNumber(values: unknown[]): number {
  const value = values[0];
  if (typeof value === 'number') return value;
  return typeof value === 'object' && value && 'real' in value ? Number(value.real) : Number(value);
}
