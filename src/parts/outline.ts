export type Corner = readonly [number, number];

/** Reads "0,0 60,0 60,20" as corners. */
export function parsePoints(text: string): Corner[] | null {
  const pairs = text.trim().split(/\s+/).map((pair) => pair.split(',').map(Number));
  return pairs.length >= 3 && pairs.every((pair) => pair.length === 2 && pair.every(Number.isFinite)) ? pairs.map(([x, y]) => [x, y] as const) : null;
}

const side = (a: Corner, b: Corner, c: Corner): number => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));

/** A usable outline has an area and sides that never cross. */
export function checkOutline(text: string): string | null {
  const points = parsePoints(text);
  if (!points) return 'Write at least three corners, such as "0,0 60,0 60,20".';
  if (points.length > 200) return 'An outline can have up to 200 corners.';
  const count = points.length;
  let area = 0;
  for (let i = 0; i < count; i++) {
    const [a, b] = [points[i], points[(i + 1) % count]];
    area += a[0] * b[1] - a[1] * b[0];
    if (a[0] === b[0] && a[1] === b[1]) return 'Two corners next to each other are the same.';
    for (let j = i + 2; j < count; j++) {
      if (i === 0 && j === count - 1) continue;
      const [c, d] = [points[j], points[(j + 1) % count]];
      if (side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0) return 'The outline crosses or touches itself.';
    }
  }
  return Math.abs(area) < 0.02 ? 'The outline has no area.' : null;
}
