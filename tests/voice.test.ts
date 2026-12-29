import { describe, expect, it } from 'vitest';
import { createProject, type Project, type WorkspaceId } from '../src/core/model';
import { reduceAll, type Operation } from '../src/core/operations';
import { parseCommand, type Intent } from '../src/voice/intents';
import { normalize } from '../src/voice/words';

const add = (id: string, type: string, name?: string): Operation => ({ type: 'ADD', entity: { id, type, name } });
const project = (workspace: WorkspaceId = 'machine', ...ops: Operation[]): Project => reduceAll(createProject('t', workspace), ops);
const say = (text: string, p: Project = project(), selection: string[] = []): Intent[] => {
  const parsed = parseCommand(text, { project: p, selection: new Set(selection) });
  if (parsed.kind !== 'intents') throw new Error(`${text} -> ${JSON.stringify(parsed)}`);
  return [...parsed.intents];
};

describe('spoken numbers', () => {
  it.each([
    ['fifty millimetres', '50 mm'], ['two hundred and fifty mm', '250 mm'], ['two point five centimeters', '2.5 cm'], ['thirty-two', '32'], ['one thousand five hundred', '1500'], ['45°', '45 degrees'],
  ])('%s', (spoken, expected) => expect(normalize(spoken)).toBe(expected));
});

describe('the phrases from the brief', () => {
  const circuit = project('electronics', add('e', 'esp32-devkit'), add('l', 'led'), add('s', 'max30102'));
  it('adds several parts at once', () => {
    expect(say('Add an ESP32-CAM and a MAX30102')).toMatchObject([{ type: 'ADD_COMPONENT', part: 'esp32-cam', count: 1 }, { type: 'ADD_COMPONENT', part: 'max30102', count: 1 }]);
    expect(say('Add three M8 bolts and two nuts')).toMatchObject([{ part: 'bolt', count: 3, params: { size: 'M8' } }, { part: 'nut', count: 2 }]);
    expect(say('Place an ESP32 development board', circuit)).toMatchObject([{ part: 'esp32-devkit' }]);
  });
  it('rotates, moves, scales and resizes', () => {
    const p = project('machine', add('c', 'cylinder'));
    expect(say('Rotate this object by 45 degrees', p, ['c'])).toEqual([{ type: 'ROTATE', targets: ['c'], axis: 'y', degrees: 45 }]);
    expect(say('rotate it ninety degrees around the x axis', p, ['c'])).toMatchObject([{ axis: 'x', degrees: 90 }]);
    expect(say('Make this cylinder 50 millimetres tall', p, ['c'])).toEqual([{ type: 'MODIFY_DIMENSIONS', targets: ['c'], params: { height: 50 } }]);
    expect(say('set the radius to 2 cm', p, ['c'])).toMatchObject([{ params: { diameter: 40 } }]);
    expect(say('Move it 20 millimetres to the right', p, ['c'])).toEqual([{ type: 'MOVE', targets: ['c'], by: [20, 0, 0] }]);
    expect(say('make it twice as big', p, ['c'])).toMatchObject([{ type: 'SCALE', factor: 2 }]);
    expect(say('make this aluminium', p, ['c'])).toMatchObject([{ type: 'SET_MATERIAL', material: 'aluminium' }]);
  });
  it('makes holes', () => {
    const p = project('machine', add('p', 'plate'));
    expect(say('Create four holes on this plate', p, ['p'])).toEqual([{ type: 'ADD_HOLES', target: 'p', count: 4, diameter: null }]);
    expect(say('drill two 5 mm holes in the plate', p)).toMatchObject([{ count: 2, diameter: 5 }]);
    expect(say('add a plate with four holes')).toMatchObject([{ type: 'ADD_COMPONENT', part: 'plate', count: 1, params: { holes: 4 } }]);
  });
  it('connects pins', () => {
    expect(say('Connect the LED anode to GPIO 5', circuit)).toEqual([{ type: 'CONNECT_COMPONENT_PINS', from: { entity: 'l', pin: 'A' }, to: { entity: 'e', pin: 'IO5' } }]);
    expect(say('connect the MAX30102 SDA to pin 21', circuit)).toMatchObject([{ from: { entity: 's', pin: 'SDA' }, to: { pin: 'IO21' } }]);
    expect(say('Connect the cathode of the LED to ground', circuit)).toMatchObject([{ from: { pin: 'K' }, to: { entity: 'e', pin: 'GND' } }]);
  });
  it('creates structures', () => {
    expect(say('Create a rectangular aluminium frame')).toMatchObject([{ part: 'frame', material: 'aluminium' }]);
    expect(say('Add a wall with a door')).toMatchObject([{ type: 'ADD_WALL', door: true, window: false }]);
    expect(say('Create a two-floor building')).toMatchObject([{ type: 'CREATE_BUILDING', storeys: 2 }]);
    expect(say('build a room 5 by 4 metres')).toMatchObject([{ type: 'CREATE_BUILDING', width: 5000, depth: 4000, roof: 'none' }]);
    expect(say('Create a mounting bracket for this sensor', circuit, ['s'])).toEqual([{ type: 'CREATE_BRACKET_FOR', target: 's' }]);
    expect(say('add a box 30 by 40 by 50 mm')).toMatchObject([{ part: 'box', params: { width: 30, height: 40, depth: 50 } }]);
    expect(say('add a 24 tooth gear with module 1.5')).toMatchObject([{ part: 'gear', count: 1, params: { teeth: 24, module: 1.5 } }]);
    expect(say('add a 10k resistor', circuit)).toMatchObject([{ part: 'resistor', count: 1, params: { ohms: 10000 } }]);
    expect(say('create the REDSENSE prototype')).toMatchObject([{ type: 'OPEN_TEMPLATE', template: 'redsense' }]);
  });
  it('controls views and the project', () => {
    expect(say('Explode this assembly')).toMatchObject([{ type: 'EXPLODE', amount: 0.6 }]);
    expect(say('Show the top view')).toEqual([{ type: 'SET_VIEW', view: 'top' }]);
    expect(say('switch to wireframe mode')).toEqual([{ type: 'SET_MODE', mode: 'wireframe' }]);
    expect(say('Undo')).toEqual([{ type: 'UNDO' }]);
    expect(say('switch to the electronics workspace')).toEqual([{ type: 'SET_WORKSPACE', workspace: 'electronics' }]);
    expect(say('export as STL')).toEqual([{ type: 'EXPORT', format: 'stl' }]);
    expect(say('show the schematic')).toEqual([{ type: 'SHOW_PANEL', panel: 'schematic' }]);
    expect(say('add a box then rotate it 30 degrees', project('machine', add('b', 'box')), ['b'])).toHaveLength(2);
  });
  it('recognises questions', () => {
    expect(say('What can I connect to this?', circuit, ['s'])).toEqual([{ type: 'ASK', question: 'compatible', target: 's', other: null }]);
    expect(say('Can I power this sensor from this board?', circuit, ['s'])).toEqual([{ type: 'ASK', question: 'can-power', target: 's', other: 'e' }]);
    expect(say('Check my circuit', circuit)).toMatchObject([{ question: 'check' }]);
  });
});

describe('unclear or unsafe speech', () => {
  it('asks one short question', () => {
    const two = project('machine', add('a', 'cylinder'), add('b', 'cylinder'));
    expect(parseCommand('delete the cylinder', { project: two, selection: new Set() })).toMatchObject({ kind: 'clarify', question: expect.stringMatching(/Which one/) });
    expect(parseCommand('rotate it', { project: two, selection: new Set(['a']) })).toMatchObject({ kind: 'clarify' });
    expect(parseCommand('delete it', { project: two, selection: new Set() })).toMatchObject({ kind: 'clarify' });
  });
  it.each(['alert(1)', 'run rm -rf slash', 'window.location = "x"', 'the weather is nice', ''])('does nothing with "%s"', (text) => {
    expect(parseCommand(text, { project: project(), selection: new Set() }).kind).toBe('unknown');
  });
});
