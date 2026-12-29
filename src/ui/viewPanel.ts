import { savePreferences, type Preferences } from '../storage/preferences';
import type { Studio } from '../studio/studio';
import { MODE_NAMES, VISUAL_MODES, type VisualMode } from '../visual';
import { button, el } from './dom';
import { row, section, segments, slider } from './fields';

/** How the design is shown. Nothing here changes the design itself. */
export function viewPanel(studio: Studio): { root: HTMLElement; refresh(): void } {
  const modes = VISUAL_MODES.map((mode) => [mode, button(MODE_NAMES[mode], `${MODE_NAMES[mode]} look`, () => studio.setMode(mode))] as [VisualMode, HTMLButtonElement]);
  const explode = slider('Spread apart', 0, (value) => studio.setExplode(value));
  const cutOn = button('', 'Turn the section view on or off', () => studio.setSection({ on: !studio.view.section.on }));
  const cutAxis = segments('Cut across', [['x', 'X'], ['y', 'Y'], ['z', 'Z']] as const, (axis) => studio.setSection({ axis, on: true }));
  const cutAt = slider('Cut position', 0.5, (at) => studio.setSection({ at, on: true }));
  const projection = segments('Camera', [['perspective', 'Perspective'], ['flat', 'Orthographic']] as const, (value) => { studio.viewport.setOrthographic(value === 'flat'); studio.onView?.(); });
  const floors = el('div', 'actions');
  const floorBlock = section('Floors', floors);
  const refresh = (): void => {
    for (const [mode, node] of modes) node.setAttribute('aria-pressed', String(mode === studio.view.mode));
    explode.set(studio.view.explode);
    const { on, axis, at } = studio.view.section;
    cutOn.textContent = on ? 'On' : 'Off';
    cutOn.setAttribute('aria-pressed', String(on));
    cutAxis.set(axis);
    cutAt.set(at);
    projection.set(studio.viewport.isOrthographic ? 'flat' : 'perspective');
    const list = studio.project.floors;
    floorBlock.hidden = studio.project.workspace !== 'architecture';
    const pick = (label: string, filter: number | null): HTMLButtonElement => {
      const node = button(label, `Show ${label.toLowerCase()}`, () => { if (filter !== null) studio.floor = filter; studio.setFloorFilter(filter); });
      node.setAttribute('aria-pressed', String(studio.layer.floorFilter === filter));
      return node;
    };
    floors.replaceChildren(pick('All floors', null), ...list.map((floor, i) => pick(floor.name, i)), button('Add floor', 'Add a floor above', () => studio.addFloor()));
  };
  const views = (['front', 'back', 'left', 'right', 'top', 'bottom', 'home'] as const).map((name) => button(name[0].toUpperCase() + name.slice(1), `${name} view`, () => studio.look(name)));
  refresh();
  studio.store.onProject(refresh);
  return {
    root: el('div', '', '', section('Look', el('div', 'actions', '', ...modes.map(([, node]) => node))),
      section('Exploded view', explode.root), section('Section view', row('Cut open', cutOn), row('Across', cutAxis.root), cutAt.root),
      section('Camera', projection.root, el('div', 'actions', '', ...views, button('Fit all', 'Show the whole project (F)', () => studio.focus([])))), floorBlock),
    refresh,
  };
}

export function settingsPanel(prefs: Preferences, apply: () => void, extras: { calibrate(): void; resetLayout(): void; introduction(): void; numbers(): void }): HTMLElement {
  const changed = (): void => { savePreferences(prefs); apply(); };
  const toggle = (label: string, hint: string, key: 'glow' | 'shadows' | 'palmMenu' | 'handSkeleton' | 'snap'): HTMLElement => {
    const node = button('', hint, () => { prefs[key] = !prefs[key]; show(); changed(); });
    const show = (): void => { node.textContent = prefs[key] ? 'On' : 'Off'; node.setAttribute('aria-pressed', String(prefs[key])); };
    show();
    return row(label, node);
  };
  const pick = <T extends string>(label: string, options: readonly (readonly [T, string])[], read: () => T, write: (value: T) => void): HTMLElement => {
    const control = segments(label, options, (value) => { write(value); control.set(value); changed(); });
    control.set(read());
    return row(label, control.root);
  };
  return el('div', '', '',
    section('Picture', pick('Quality', [['auto', 'Auto'], ['high', 'High'], ['low', 'Low']] as const, () => prefs.quality, (value) => (prefs.quality = value)), toggle('Glow', 'Soft glow in the hologram look', 'glow'), toggle('Shadows', 'Shadows on the ground', 'shadows')),
    section('Moving parts', toggle('Snapping', 'Catch edges, centres and the grid', 'snap'),
      pick('Snap step', [['1', '1 mm'], ['2.54', '2.54'], ['5', '5'], ['10', '10']] as const, () => String(prefs.grid) as '1', (value) => (prefs.grid = Number(value)))),
    section('Hands', toggle('Palm menu', 'Hold an open palm still to open the menu', 'palmMenu'), toggle('Skeleton', 'Draw the hand over the 3D view', 'handSkeleton'),
      pick('Two-hand turn', [['auto', 'Auto'], ['x', 'X'], ['y', 'Y'], ['z', 'Z']] as const, () => prefs.turnAxis, (value) => (prefs.turnAxis = value)),
      el('div', 'actions', '', button('Calibrate hands', 'Takes about 20 seconds (C)', extras.calibrate))),
    section('Help', el('div', 'actions', '', button('Introduction', 'Show the first steps again', extras.introduction), button('Live numbers', 'Frame rate and tracking numbers (D)', extras.numbers), button('Reset panels', 'Put every panel back where it began', extras.resetLayout))));
}
