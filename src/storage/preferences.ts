import type { AxisName } from '../geometry/transforms';

export interface Preferences {
  quality: 'auto' | 'high' | 'low';
  glow: boolean;
  shadows: boolean;
  palmMenu: boolean;
  handSkeleton: boolean;
  snap: boolean;
  grid: number;
  turnAxis: AxisName | 'auto';
  introduced: boolean;
  recent: string[];
}

const KEY = 'holocad.preferences.v1';
const START: Preferences = { quality: 'auto', glow: true, shadows: true, palmMenu: true, handSkeleton: true, snap: true, grid: 1, turnAxis: 'auto', introduced: false, recent: [] };

export function loadPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    const out = { ...START };
    for (const key of Object.keys(START) as (keyof Preferences)[]) {
      if (typeof saved[key] === typeof START[key] && Array.isArray(saved[key]) === Array.isArray(START[key])) Object.assign(out, { [key]: saved[key] });
    }
    return out;
  } catch {
    return { ...START };
  }
}

export function savePreferences(value: Preferences): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Settings then last only for this visit.
  }
}
