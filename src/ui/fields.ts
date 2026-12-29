import type { ParamValue, UnitId } from '../core/model';
import { formatLength, parseLength } from '../core/units';
import type { ParamDef } from '../parts/types';
import { button, el } from './dom';

/** One labelled control. `set` updates it without disturbing someone who is typing. */
export interface Field { readonly root: HTMLElement; set(value: ParamValue): void }

const stepFor = (value: number, def: ParamDef): number => {
  if (def.kind === 'count') return 1;
  if (def.kind === 'angle') return 15;
  const size = Math.abs(value);
  return size < 5 ? 0.5 : size < 100 ? 1 : size < 1000 ? 10 : 100;
};

/** A control for any part setting. `change` returns false when the value was refused. */
export function field(def: ParamDef, value: ParamValue, units: UnitId, change: (value: ParamValue) => boolean): Field {
  let current = value;
  const commit = (next: ParamValue): void => {
    if (next === current) return show();
    const before = current;
    current = next;
    if (!change(next)) current = before;
    show();
  };
  let show = (): void => {};
  let root: HTMLElement;

  if (def.kind === 'flag') {
    const node = button('', def.label, () => commit(!current));
    show = () => {
      node.textContent = current ? 'On' : 'Off';
      node.setAttribute('aria-pressed', String(current === true));
    };
    root = row(def.label, node);
  } else if (def.kind === 'choice') {
    const choices = def.choices ?? [];
    if (choices.length <= 3 && choices.join('').length < 22) {
      const nodes = choices.map((choice) => button(choice, `${def.label}: ${choice}`, () => commit(choice)));
      show = () => nodes.forEach((node, i) => node.setAttribute('aria-pressed', String(choices[i] === current)));
      root = row(def.label, el('div', 'segments', '', ...nodes));
    } else {
      const select = el('select');
      select.setAttribute('aria-label', def.label);
      select.append(...choices.map((choice) => new Option(choice, choice)));
      select.addEventListener('change', () => commit(select.value));
      show = () => (select.value = String(current));
      root = row(def.label, select);
    }
  } else {
    const input = el('input');
    input.type = 'text';
    input.setAttribute('aria-label', def.label);
    const isLength = def.kind === 'length';
    const text = (): string => (typeof current === 'number' ? (isLength ? formatLength(current, units, false) : String(Math.round(current * 1000) / 1000)) : String(current));
    show = () => {
      if (document.activeElement !== input) input.value = text();
      else if (input.dataset.was !== undefined && input.value !== input.dataset.was) return;
      else input.value = text();
      input.dataset.was = input.value;
    };
    const read = (): void => {
      if (def.kind === 'text') return commit(input.value);
      const next = isLength ? parseLength(input.value, units) : Number(input.value.replace(',', '.').replace(/[^\d.eE+-]/g, ''));
      delete input.dataset.was;
      if (next === null || !Number.isFinite(next) || !input.value.trim()) input.value = text();
      else commit(def.kind === 'count' ? Math.round(next) : next);
    };
    input.addEventListener('change', read);
    input.addEventListener('focus', () => input.select());
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') input.blur();
      if (event.key === 'Escape') {
        input.value = text();
        input.blur();
      }
      event.stopPropagation();
    });
    if (def.kind === 'text') root = row(def.label, input);
    else {
      input.inputMode = 'decimal';
      const nudge = (sign: number) => (): void => {
        const step = stepFor(Number(current), def) * sign;
        commit(Math.min(def.max ?? Infinity, Math.max(def.min ?? -Infinity, Math.round((Number(current) + step) * 1e4) / 1e4)));
      };
      const unit = isLength ? units : def.unit ?? (def.kind === 'angle' ? '°' : '');
      root = row(unit ? `${def.label} (${unit})` : def.label, el('div', 'stepper', '', button('−', `Less ${def.label.toLowerCase()}`, nudge(-1)), input, button('+', `More ${def.label.toLowerCase()}`, nudge(1))));
    }
  }
  show();
  return { root, set: (next) => { current = next; show(); } };
}

export function row(label: string, ...controls: Node[]): HTMLElement {
  return el('div', 'field', '', el('span', 'field-label', label), ...controls);
}

export function section(title: string, ...children: Node[]): HTMLElement {
  return el('section', 'block', '', el('h3', '', title), ...children);
}

/** Buttons side by side where one is active. */
export function segments<T extends string>(label: string, options: readonly (readonly [T, string])[], pick: (value: T) => void): { root: HTMLElement; set(value: T | null): void } {
  const nodes = options.map(([value, name]) => button(name, `${label}: ${name}`, () => pick(value)));
  const root = el('div', 'segments', '', ...nodes);
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', label);
  return { root, set: (value) => nodes.forEach((node, i) => node.setAttribute('aria-pressed', String(options[i][0] === value))) };
}

export function slider(label: string, value: number, change: (value: number) => void): { root: HTMLElement; set(value: number): void } {
  const input = el('input');
  Object.assign(input, { type: 'range', min: '0', max: '100', step: '1' });
  input.setAttribute('aria-label', label);
  const output = el('output', 'dim');
  const show = (percent: number): void => { output.textContent = `${Math.round(percent)}%`; };
  input.addEventListener('input', () => { show(Number(input.value)); change(Number(input.value) / 100); });
  const set = (next: number): void => { input.value = String(next * 100); show(next * 100); };
  set(value);
  return { root: el('label', 'slider', '', el('span', 'field-label', label), input, output), set };
}
