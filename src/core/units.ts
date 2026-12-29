import type { UnitId } from './model';

export const MM_PER: Record<UnitId, number> = { mm: 1, cm: 10, m: 1000, in: 25.4 };
const DECIMALS: Record<UnitId, number> = { mm: 1, cm: 2, m: 3, in: 3 };

const trim = (text: string): string => (text.includes('.') ? text.replace(/\.?0+$/, '') : text);

export function formatLength(mm: number, unit: UnitId, withUnit = true): string {
  const text = trim((mm / MM_PER[unit]).toFixed(DECIMALS[unit]));
  return `${text === '-0' ? '0' : text}${withUnit ? ` ${unit}` : ''}`;
}

const UNIT_WORDS: readonly [RegExp, number][] = [
  [/^(mm|millimet(er|re)s?)$/, 1], [/^(cm|centimet(er|re)s?)$/, 10], [/^(m|met(er|re)s?)$/, 1000],
  [/^(in|inch|inches|")$/, 25.4], [/^(ft|foot|feet)$/, 304.8],
];

export function unitFactor(word: string): number | null {
  const found = UNIT_WORDS.find(([pattern]) => pattern.test(word.toLowerCase()));
  return found ? found[1] : null;
}

/** Reads "50", "5 cm" or "2in" as millimetres. A bare number uses the project unit. */
export function parseLength(text: string, unit: UnitId): number | null {
  const match = /^\s*(-?\d*\.?\d+)\s*([a-z"]*)\s*$/i.exec(text);
  if (!match) return null;
  const factor = match[2] ? unitFactor(match[2]) : MM_PER[unit];
  return factor === null ? null : Number(match[1]) * factor;
}

export function formatArea(mm2: number): string {
  return mm2 >= 1e5 ? `${(mm2 / 1e6).toFixed(2)} m²` : `${(mm2 / 100).toFixed(1)} cm²`;
}
