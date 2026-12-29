import type { Project } from '../core/model';
import { formatLength } from '../core/units';
import { wallEnds, wallOpenings } from '../geometry/entityGeometry';
import { findRooms, wallSegment } from '../geometry/rooms';

const esc = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A 2D floor plan with openings, room areas and wall lengths, as SVG text. */
export function planSvg(project: Project, floor = 0): string {
  const walls = project.entities.filter((entity) => entity.type === 'wall' && entity.floor === floor && !entity.hidden);
  if (!walls.length) return '';
  const ends = walls.flatMap((wall) => { const s = wallSegment(wall); return [s.a, s.b]; });
  const margin = 1200;
  const x0 = Math.min(...ends.map((p) => p.x)) - margin, z0 = Math.min(...ends.map((p) => p.z)) - margin;
  const w = Math.max(...ends.map((p) => p.x)) + margin - x0, d = Math.max(...ends.map((p) => p.z)) + margin - z0;
  const size = Math.max(w, d) / 42;
  const out: string[] = [];
  const rooms = findRooms(walls);
  rooms.forEach((room, i) => {
    out.push(`<polygon points="${room.outline.map((p) => `${p.x.toFixed(0)},${p.z.toFixed(0)}`).join(' ')}" fill="#0e2027"/>`);
    out.push(`<text x="${room.center.x}" y="${room.center.z}" fill="#dcebf0" font-size="${size}" text-anchor="middle">Room ${i + 1}</text><text x="${room.center.x}" y="${room.center.z + size * 1.3}" fill="#8fa9b3" font-size="${size * 0.85}" text-anchor="middle">${(room.area / 1e6).toFixed(2)} m²</text>`);
  });
  for (const wall of walls) {
    const half = Number(wall.params.length) / 2, t = Number(wall.params.thickness);
    const [grow, growEnd] = wallEnds(wall, project);
    const parts = [`<rect x="${-half - grow}" y="${-t / 2}" width="${half * 2 + grow + growEnd}" height="${t}" fill="#9fb8c1"/>`];
    for (const o of wallOpenings(wall, project)) {
      const width = o.right - o.left;
      parts.push(`<rect x="${o.left}" y="${-t / 2 - 2}" width="${width}" height="${t + 4}" fill="#05080b"/>`);
      parts.push(o.bottom > -Number(wall.params.height) / 2 + 1
        ? `<path d="M${o.left} 0H${o.right}" stroke="#3fd8ff" stroke-width="${t * 0.25}"/>`
        : `<path d="M${o.left} 0V${width}A${width} ${width} 0 0 0 ${o.right} 0" fill="none" stroke="#ffb648" stroke-width="${size * 0.1}"/>`);
    }
    parts.push(`<text x="0" y="${-t / 2 - size * 0.5}" fill="#8fa9b3" font-size="${size * 0.75}" text-anchor="middle">${esc(formatLength(half * 2, project.units))}</text>`);
    out.push(`<g transform="translate(${wall.position[0]} ${wall.position[2]}) rotate(${-wall.rotation[1]})">${parts.join('')}</g>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${z0} ${w} ${d}" font-family="Segoe UI, system-ui, sans-serif"><rect x="${x0}" y="${z0}" width="${w}" height="${d}" fill="#05080b"/>${out.join('')}</svg>`;
}
