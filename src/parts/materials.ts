export interface Material {
  readonly id: string;
  readonly name: string;
  readonly color: number;
  readonly metalness: number;
  readonly roughness: number;
  /** kg per cubic metre, from general reference. Good for estimates only. */
  readonly density: number;
}
const m = (id: string, name: string, color: number, metalness: number, roughness: number, density: number): Material =>
  ({ id, name, color, metalness, roughness, density });

export const MATERIALS: readonly Material[] = [
  m('steel', 'Steel', 0x9aa6ac, 0.75, 0.42, 7850), m('stainless', 'Stainless steel', 0xc3cdd1, 0.8, 0.32, 8000),
  m('spring-steel', 'Spring steel', 0x7f8b92, 0.75, 0.35, 7850), m('aluminium', 'Aluminium', 0xb9c4c9, 0.6, 0.45, 2700),
  m('brass', 'Brass', 0xc7a24a, 0.75, 0.35, 8500), m('copper', 'Copper', 0xc17a4c, 0.75, 0.35, 8960),
  m('abs', 'ABS plastic', 0x39464d, 0, 0.6, 1050), m('pla', 'PLA plastic', 0x4b7f8f, 0, 0.55, 1240),
  m('acrylic', 'Acrylic', 0x9fd6e4, 0, 0.12, 1180), m('rubber', 'Rubber', 0x23282b, 0, 0.9, 1200),
  m('painted', 'Painted metal', 0x8a979d, 0.2, 0.5, 7850), m('wood', 'Wood', 0x9a7048, 0, 0.75, 650),
  m('concrete', 'Concrete', 0x848b8d, 0, 0.95, 2400), m('plaster', 'Plastered masonry', 0xc9cfd0, 0, 0.95, 1800),
  m('tile', 'Roof tile', 0x8b4b39, 0, 0.8, 2000), m('glass', 'Glass', 0x8fd0e0, 0, 0.08, 2500),
];
const byId = new Map(MATERIALS.map((material) => [material.id, material]));
export const materialOf = (id: string | null): Material => byId.get(id ?? '') ?? MATERIALS[0];
export const isMaterial = (id: string): boolean => byId.has(id);
