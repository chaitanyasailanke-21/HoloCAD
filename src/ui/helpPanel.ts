import { el } from './dom';
import { section } from './fields';

const table = (rows: readonly (readonly [string, string])[]): HTMLElement => el('dl', 'facts', '', ...rows.flatMap(([a, b]) => [el('dt', '', a), el('dd', '', b)]));

export const helpPanel = (): HTMLElement => el('div', '', '',
  section('Hands', table([
    ['Point', 'Aim. Parts and buttons light up.'], ['Quick pinch', 'Select or press'], ['Pinch and hold a part', 'Grab and move it'], ['Pinch and hold empty space', 'Turn the view'],
    ['Both hands pinch, part selected', 'Spread to resize, or turn'], ['Both hands pinch, nothing selected', 'Zoom and slide the view'], ['Open palm, still', 'Menu'], ['Two open palms', 'Box around parts. Pinch with one hand to select them.'],
    ['Pinch a panel title or corner', 'Move or resize the panel'], ['Pinch and pull a list', 'Scroll'],
  ])),
  section('Mouse', table([
    ['Drag a part', 'Move'], ['Drag empty space', 'Turn the view'], ['Right-drag', 'Slide the view'], ['Wheel', 'Zoom'], ['Shift-click', 'Select several'], ['Shift-drag', 'Box select'], ['Right-click', 'Menu'], ['Double-click', 'Look at a part'],
  ])),
  section('Keys', table([
    ['Q', 'Select tool'], ['W', 'Wires (electronics) or walls (architecture)'], ['E', 'Draw a shape'], ['M', 'Measure'], ['1, 2, 3', 'Handles: move, turn, size'], ['G, V, B', 'Drag on ground, upright, push and pull'],
    ['Arrows, Page Up, Page Down', 'Move 10 mm, or 1 mm with Shift'], ['Del', 'Delete'], ['Ctrl+D, Ctrl+G, L', 'Duplicate, group, lock'], ['F, R', 'Look at selection, reset view'], ['Ctrl+Z, Ctrl+Y, Ctrl+S', 'Undo, redo, save'],
    ['Hold Space', 'Talk'], ['/', 'Type a command'], ['H, C, D', 'Camera, calibrate, live numbers'], ['Tab in the 3D view', 'Hide or show panels'], ['Esc', 'Stop or close'],
  ])),
  section('Things you can say or type', el('ul', 'plain', '', ...[
    'Add three M8 bolts', 'Add a plate 100 by 60 by 5 mm with four holes', 'Rotate this by 45 degrees', 'Make it 50 millimetres tall', 'Move it 20 mm right', 'Make this aluminium', 'Connect the LED anode to GPIO 5', 'Create a bracket for this sensor',
    'Create an enclosure for this', 'Create a two-floor building', 'Add a wall with a door', 'Explode this assembly', 'Show the top view', 'Switch to wireframe mode', 'What can I connect to this?', 'Can I power this from the ESP32?', 'Check my circuit', 'Export as STL', 'Undo',
  ].map((text) => el('li', '', text)))),
);
