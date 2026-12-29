/** Every colour and visual effect of the 3D view lives here. */
export const VISUAL = {
  background: 0x05080b,
  blueprintBackground: 0x0b2c4d,
  hologram: { color: 0x2fc4ee, fill: 0.2, rim: 0.85, scanStrength: 0.1, scanSpacingPx: 5 },
  edges: { idle: 0x2b7f96, hover: 0x8becff, selected: 0x5fe3ff, locked: 0x8f7a4a, blueprint: 0xd4e8f7, solid: 0x10181c },
  highlight: { hover: 0.18, selected: 0.32 },
  sectionCut: 0xffb648,
  bloom: { strength: 0.32, radius: 0.5, threshold: 0.55 },
  grid: { minor: 0x1b4552, major: 0x2f8098 },
  gridSteps: { machine: [10, 100], electronics: [2.54, 25.4], architecture: [100, 1000] },
  /** Move handles: across, up, deep, and the one in use. */
  handles: [0xe0705c, 0x7fd08a, 0x5aa2ff, 0xffffff],
  pins: { ground: 0x8fa9b3, power: 0xffb648, signal: 0x3fd8ff, passive: 0xd6e4e8 },
} as const;

export const VISUAL_MODES = ['hologram', 'solid', 'transparent', 'wireframe', 'xray', 'blueprint'] as const;
export type VisualMode = (typeof VISUAL_MODES)[number];
export const MODE_NAMES: Record<VisualMode, string> = {
  hologram: 'Hologram', solid: 'Solid', transparent: 'Transparent', wireframe: 'Wireframe', xray: 'X-ray', blueprint: 'Blueprint',
};
