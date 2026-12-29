import { describe, expect, it } from 'vitest';
import { analyse } from '../src/circuits/nets';
import { bomCsv, connectionsCsv, csvCell, kicadNetlist, pinMapCsv } from '../src/circuits/reports';
import { checkCircuit, ledResistor, nextE12 } from '../src/circuits/rules';
import { layoutSchematic, schematicSvg } from '../src/circuits/schematic';
import { simulate, toSpice } from '../src/circuits/spice';
import { createProject, type Params, type Project } from '../src/core/model';
import { reduceAll, type Operation } from '../src/core/operations';
import { RECORDS } from '../src/knowledge/records';
import { PARTS } from '../src/parts/registry';

const part = (id: string, type: string, params: Params = {}): Operation => ({ type: 'ADD', entity: { id, type, params } });
const wire = (from: string, to: string): Operation => {
  const [a, b] = [from.split('.'), to.split('.')];
  return { type: 'CONNECT', from: { entity: a[0], pin: a[1] }, to: { entity: b[0], pin: b[1] } };
};
const build = (...ops: Operation[]): Project => reduceAll(createProject(), ops);
const titles = (project: Project): string[] => checkCircuit(project).map((issue) => issue.title);
const ledCircuit = (...extra: Operation[]): Project => build(
  part('esp', 'esp32-devkit'), part('r', 'resistor', { ohms: 220 }), part('d', 'led'),
  wire('esp.IO25', 'r.1'), wire('r.2', 'd.A'), wire('d.K', 'esp.GND'), ...extra,
);

describe('nets', () => {
  it('joins wires, board grounds and breadboard rows', () => {
    const project = build(part('b', 'breadboard'), part('r', 'resistor'), part('q', 'resistor'), wire('r.1', 'b.3a'), wire('q.1', 'b.3a'), wire('q.2', 'b.3b'));
    const circuit = analyse(project);
    expect(circuit.netOf('r', '1')).toBe(circuit.netOf('q', '1'));
    expect(circuit.netOf('q', '1')).not.toBe(circuit.netOf('q', '2'));
    const esp = analyse(build(part('e', 'esp32-devkit'), part('r', 'resistor'), wire('e.GND', 'r.1'), wire('e.GND2', 'r.2')));
    expect(esp.netOf('r', '1')).toBe(esp.netOf('r', '2'));
  });
});

describe('rules', () => {
  it('accepts a correct LED circuit', () => {
    expect(checkCircuit(ledCircuit()).filter((issue) => issue.severity !== 'info')).toEqual([]);
  });
  it('finds a short circuit', () => {
    expect(titles(build(part('b', 'battery'), part('r', 'resistor'), wire('b.+', 'r.1'), wire('b.-', 'r.1')))).toContain('Short circuit');
  });
  it('finds an LED without a resistor, and a reversed LED', () => {
    const bare = build(part('e', 'esp32-devkit'), part('d', 'led'), wire('e.IO25', 'd.A'), wire('d.K', 'e.GND'));
    expect(titles(bare)).toContain('LED needs a resistor');
    const reversed = build(part('e', 'esp32-devkit'), part('d', 'led'), wire('e.IO25', 'd.K'), wire('d.A', 'e.GND'));
    expect(titles(reversed)).toContain('LED is backwards');
  });
  it('warns about 5 V signals into a 3.3 V board', () => {
    expect(titles(build(part('e', 'esp32-devkit'), part('s', 'ultrasonic'), wire('s.ECHO', 'e.IO26')))).toContain('Logic voltage too high');
  });
  it('checks supply voltage in both directions', () => {
    expect(titles(build(part('b', 'battery', { variant: '9 V block' }), part('s', 'bmp280'), wire('b.+', 's.VCC'), wire('b.-', 's.GND')))).toContain('Voltage too high');
    expect(titles(build(part('b', 'battery'), part('s', 'ultrasonic'), wire('b.+', 's.VCC'), wire('b.-', 's.GND')))).toContain('Voltage too low');
  });
  it('notices swapped I2C lines, motors on pins and missing grounds', () => {
    expect(titles(build(part('a', 'bmp280'), part('b', 'oled'), wire('a.SCL', 'b.SDA')))).toContain('I2C lines swapped');
    const motor = titles(build(part('e', 'esp32-devkit'), part('m', 'dc-motor'), wire('e.IO25', 'm.+'), wire('m.-', 'e.GND')));
    expect(motor).toContain('Pin cannot drive this load');
    expect(titles(build(part('e', 'esp32-devkit'), part('s', 'bmp280'), wire('e.3V3', 's.VCC')))).toContain('Ground not connected');
  });
  it('calculates LED resistors', () => {
    expect(ledResistor(5, 2, 10)).toMatchObject({ exact: 300, standard: 330 });
    expect(ledResistor(2, 3, 10)).toBeNull();
    expect(nextE12(1000)).toBe(1000);
  });
});

describe('simulation with ngspice', () => {
  it('solves an LED circuit from a battery', async () => {
    const project = build(part('b', 'battery', { variant: '9 V block' }), part('r', 'resistor', { ohms: 700 }), part('d', 'led', { forward: 2 }),
      wire('b.+', 'r.1'), wire('r.2', 'd.A'), wire('d.K', 'b.-'));
    const result = await simulate(project);
    expect(result.milliamps.get('r')).toBeGreaterThan(9.8);
    expect(result.milliamps.get('r')).toBeLessThan(10.2);
    expect(result.milliamps.get('d')).toBeCloseTo(result.milliamps.get('r')!, 4);
  }, 30000);
  it('solves a divider and a MOSFET switch', async () => {
    const divider = build(part('b', 'battery', { variant: '9 V block' }), part('x', 'resistor', { ohms: 1000 }), part('y', 'resistor', { ohms: 2000 }),
      wire('b.+', 'x.1'), wire('x.2', 'y.1'), wire('y.2', 'b.-'));
    const solved = await simulate(divider);
    expect(solved.volts.get(analyse(divider).netOf('x', '2')!.name)).toBeCloseTo(6, 2);
    const project = build(part('e', 'esp32-devkit'), part('m', 'mosfet'), part('r', 'resistor', { ohms: 100 }), part('b', 'battery', { variant: '9 V block' }),
      wire('b.+', 'r.1'), wire('r.2', 'm.D'), wire('m.S', 'b.-'), wire('b.-', 'e.GND'), wire('e.IO25', 'm.G'));
    expect((await simulate(project, true)).milliamps.get('r')).toBeCloseTo(90, 0);
    expect((await simulate(project, false)).milliamps.get('r')).toBeLessThan(0.01);
  }, 30000);
  it('refuses circuits without ground or power, and names parts it cannot model', () => {
    expect(() => toSpice(createProject())).toThrow(/no wires/);
    expect(() => toSpice(build(part('r', 'resistor'), part('q', 'resistor'), wire('r.1', 'q.1')))).toThrow(/ground/);
    const sensor = toSpice(build(part('e', 'esp32-devkit'), part('s', 'bmp280'), wire('e.3V3', 's.VCC'), wire('e.GND', 's.GND')));
    expect(sensor.skipped).toHaveLength(1);
  });
});

describe('schematic and reports', () => {
  it('draws every part and signal wire, with wires clear of the parts', () => {
    const project = ledCircuit(part('s', 'max30102'), wire('esp.IO21', 's.SDA'), wire('esp.IO22', 's.SCL'), wire('esp.3V3', 's.VIN'), wire('s.GND', 'esp.GND2'));
    const drawing = layoutSchematic(project);
    expect(drawing.parts).toHaveLength(4);
    for (const w of drawing.wires) {
      for (let i = 1; i < w.points.length; i++) {
        const [[x1, y1], [x2, y2]] = [w.points[i - 1], w.points[i]];
        for (const p of drawing.parts) {
          const hit = Math.max(x1, x2) > p.x + 1 && Math.min(x1, x2) < p.x + p.w - 1 && Math.max(y1, y2) > p.y + 1 && Math.min(y1, y2) < p.y + p.h - 1;
          expect(hit, `wire ${w.id} crosses ${p.ref}`).toBe(false);
        }
      }
    }
    expect(schematicSvg(project)).toMatch(/^<svg.*<\/svg>$/);
  });
  it('writes tables and a balanced KiCad netlist', () => {
    const project = ledCircuit();
    expect(bomCsv(project)).toContain('220 Ω');
    expect(pinMapCsv(project)).toContain('IO25');
    expect(connectionsCsv(project).split('\r\n')).toHaveLength(4);
    const netlist = kicadNetlist(project);
    expect(netlist.split('(').length).toBe(netlist.split(')').length);
    expect(netlist).toContain('(pinfunction "IO25")');
  });
  it('never lets a cell become a spreadsheet formula', () => {
    expect(csvCell('=HYPERLINK("x")')).toMatch(/^"'=/);
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('-5')).toBe('-5');
  });
  it('has a knowledge record for every part that names one', () => {
    for (const def of PARTS) if (def.knowledge) expect(RECORDS[def.knowledge], def.type).toBeDefined();
    for (const [key, record] of Object.entries(RECORDS)) {
      if (record.status === 'manufacturer verified') expect(record.source, key).toMatch(/^https:/);
    }
  });
});
