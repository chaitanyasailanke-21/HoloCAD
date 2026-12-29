/**
 * Common metric sizes in mm: hexagon width (ISO 4017/4032 series), washers (ISO 7089),
 * coarse pitch (ISO 261) and medium clearance hole (ISO 273). Entered from general
 * engineering reference, so check the standard itself before manufacture.
 */
const row = (
  d: number, flats: number, head: number, nut: number, washerInner: number, washerOuter: number, washerThick: number,
  pitch: number, clearance: number,
) => ({ d, flats, head, nut, washerInner, washerOuter, washerThick, pitch, clearance });

export const METRIC = {
  M3: row(3, 5.5, 2, 2.4, 3.2, 7, 0.5, 0.5, 3.4),
  M4: row(4, 7, 2.8, 3.2, 4.3, 9, 0.8, 0.7, 4.5),
  M5: row(5, 8, 3.5, 4.7, 5.3, 10, 1, 0.8, 5.5),
  M6: row(6, 10, 4, 5.2, 6.4, 12, 1.6, 1, 6.6),
  M8: row(8, 13, 5.3, 6.8, 8.4, 16, 1.6, 1.25, 9),
  M10: row(10, 16, 6.4, 8.4, 10.5, 20, 2, 1.5, 11),
  M12: row(12, 18, 7.5, 10.8, 13, 24, 2.5, 1.75, 13.5),
  M16: row(16, 24, 10, 14.8, 17, 30, 3, 2, 17.5),
  M20: row(20, 30, 12.5, 18, 21, 37, 3, 2.5, 22),
} as const;

export type MetricSize = keyof typeof METRIC;

/** Deep-groove ball bearings: bore, outside diameter, width in mm (ISO 15 boundary dimensions). */
export const BEARINGS: Record<string, readonly [number, number, number]> = {
  '608': [8, 22, 7], '6000': [10, 26, 8], '6001': [12, 28, 8], '6002': [15, 32, 9], '6003': [17, 35, 10],
  '6004': [20, 42, 12], '6005': [25, 47, 12], '6200': [10, 30, 9], '6201': [12, 32, 10], '6202': [15, 35, 11],
  '6203': [17, 40, 12], '6204': [20, 47, 14], '6205': [25, 52, 15],
};
