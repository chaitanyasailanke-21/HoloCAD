import * as THREE from 'three';
import { VISUAL, type VisualMode } from '../visual';

export type Highlight = 'none' | 'hover' | 'selected';

/**
 * Shared materials for each look. Part colours are stored in the geometry, so hundreds
 * of parts use only a handful of materials.
 */
export class MaterialLibrary {
  /** Zero, one or more cutting planes for the section view. */
  readonly clipping: THREE.Plane[] = [];
  private readonly cache = new Map<string, THREE.Material>();
  private readonly lines = new Map<string, THREE.LineBasicMaterial>();

  surface(mode: VisualMode, highlight: Highlight, metal: boolean): THREE.Material {
    const key = `${mode}|${highlight}|${mode === 'solid' ? metal : ''}`;
    let material = this.cache.get(key);
    if (!material) this.cache.set(key, (material = this.create(mode, highlight, metal)));
    return material;
  }

  edge(mode: VisualMode, highlight: Highlight, locked: boolean): THREE.LineBasicMaterial {
    const key = `${mode}|${highlight}|${locked}`;
    let material = this.lines.get(key);
    if (!material) {
      const { edges } = VISUAL;
      const idle = mode === 'blueprint' ? edges.blueprint : mode === 'solid' ? edges.solid : locked ? edges.locked : edges.idle;
      const faint = highlight === 'none' && (mode === 'xray' ? 0.35 : mode === 'solid' ? 0.5 : 0.9);
      material = new THREE.LineBasicMaterial({
        color: highlight === 'selected' ? edges.selected : highlight === 'hover' ? edges.hover : idle,
        transparent: faint !== false, opacity: faint === false ? 1 : faint, clippingPlanes: this.clipping,
      });
      this.lines.set(key, material);
    }
    return material;
  }

  /** Call after planes are added or removed. */
  refresh(): void {
    const cutting = this.clipping.length > 0;
    for (const material of this.cache.values()) {
      material.side = cutting ? THREE.DoubleSide : THREE.FrontSide;
      material.needsUpdate = true;
    }
    for (const material of this.lines.values()) material.needsUpdate = true;
  }

  private create(mode: VisualMode, highlight: Highlight, metal: boolean): THREE.Material {
    const glow = highlight === 'none' ? 0 : VISUAL.highlight[highlight];
    const common = {
      vertexColors: true, clippingPlanes: this.clipping, side: this.clipping.length ? THREE.DoubleSide : THREE.FrontSide,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    };
    let material: THREE.Material;
    if (mode === 'wireframe') {
      // Hides edges behind the part while leaving the part itself invisible.
      material = new THREE.MeshBasicMaterial({ ...common, colorWrite: false, depthWrite: false });
    } else if (mode === 'blueprint') {
      material = new THREE.MeshBasicMaterial({ ...common, vertexColors: false, color: highlight === 'none' ? VISUAL.blueprintBackground : 0x1a5a8a });
    } else if (mode === 'hologram') {
      material = new THREE.MeshLambertMaterial({ ...common, transparent: true, emissive: VISUAL.hologram.color, emissiveIntensity: glow });
    } else {
      const see = mode === 'transparent' ? 0.32 : mode === 'xray' ? (highlight === 'none' ? 0.07 : 0.6) : 1;
      material = new THREE.MeshStandardMaterial({
        ...common, metalness: metal ? 0.45 : 0, roughness: metal ? 0.42 : 0.7, emissive: 0x3fd8ff, emissiveIntensity: glow,
        transparent: see < 1, opacity: see, depthWrite: see === 1,
      });
    }
    this.patch(material, mode === 'hologram');
    return material;
  }

  /** Adds the hologram rim and scan lines, and fills the inside of cut parts with one flat colour. */
  private patch(material: THREE.Material, hologram: boolean): void {
    const { color, fill, rim, scanStrength, scanSpacingPx } = VISUAL.hologram;
    const cut = new THREE.Color(VISUAL.sectionCut);
    const tint = new THREE.Color(color);
    const vec = (c: THREE.Color): string => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
    const effect = !hologram ? '' : /* glsl */ `
      float facing = abs(dot(normalize(normal), normalize(vViewPosition)));
      float edgeGlow = pow(1.0 - facing, 2.0);
      float scan = 1.0 - ${scanStrength.toFixed(3)} * step(0.5, fract(gl_FragCoord.y / ${scanSpacingPx.toFixed(1)}));
      outgoingLight = (mix(outgoingLight, ${vec(tint)}, 0.55) * 0.55 + ${vec(tint)} * edgeGlow * ${rim.toFixed(3)}) * scan;
      diffuseColor.a = clamp(${fill.toFixed(3)} + edgeGlow * 0.6 + emissiveAmount, 0.0, 0.95);`;
    material.onBeforeCompile = (shader) => {
      if (!shader.fragmentShader.includes('#include <opaque_fragment>')) return;
      const amount = hologram ? 'float emissiveAmount = max(emissive.r, max(emissive.g, emissive.b)) * 0.8;' : '';
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `${amount}${effect}
        #if NUM_CLIPPING_PLANES > 0
          if (!gl_FrontFacing) { outgoingLight = ${vec(cut)} * 0.6; diffuseColor.a = 1.0; }
        #endif
        #include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => (hologram ? 'holo' : 'plain');
  }
}
