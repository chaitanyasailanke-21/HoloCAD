import * as THREE from 'three';
import { VISUAL } from '../visual';

export interface GroundGrid {
  readonly mesh: THREE.Mesh;
  setSteps(minor: number, major: number): void;
  /** Keeps the grid centred under the view and sized to it. */
  follow(target: THREE.Vector3, distance: number): void;
}

/** A single quad whose shader draws the minor and major lines that fade with distance. */
export function createGroundGrid(): GroundGrid {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uMinor: { value: new THREE.Color(VISUAL.grid.minor) },
      uMajor: { value: new THREE.Color(VISUAL.grid.major) },
      uSteps: { value: new THREE.Vector2(10, 100) },
      uCenter: { value: new THREE.Vector2() },
      uFade: { value: 1800 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      uniform vec3 uMinor;
      uniform vec3 uMajor;
      uniform vec2 uSteps;
      uniform vec2 uCenter;
      uniform float uFade;
      float lines(vec2 p, float stepMm) {
        vec2 c = p / stepMm;
        vec2 w = fwidth(c);
        vec2 g = abs(fract(c - 0.5) - 0.5) / max(w, 1e-5);
        float line = 1.0 - min(min(g.x, g.y), 1.0);
        return line * (1.0 - smoothstep(0.15, 0.5, max(w.x, w.y)));
      }
      void main() {
        float fade = 1.0 - smoothstep(uFade * 0.2, uFade, length(vWorld.xz - uCenter));
        float minor = lines(vWorld.xz, uSteps.x) * 0.2;
        float major = lines(vWorld.xz, uSteps.y) * 0.45;
        float alpha = max(minor, major) * fade;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(mix(uMinor, uMajor, step(minor, major)), alpha);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material);
  mesh.name = 'ground-grid';
  mesh.frustumCulled = false;
  const steps = new THREE.Vector2(10, 100);
  return {
    mesh,
    setSteps: (minor, major) => void steps.set(minor, major),
    follow(target, distance) {
      // Far away, lines ten times farther apart keep the ground readable.
      const factor = 10 ** Math.max(0, Math.round(Math.log10(distance / (steps.y * 8))));
      (material.uniforms.uSteps.value as THREE.Vector2).copy(steps).multiplyScalar(factor);
      const fade = distance * 3.2;
      material.uniforms.uFade.value = fade;
      (material.uniforms.uCenter.value as THREE.Vector2).set(target.x, target.z);
      mesh.position.set(target.x, 0, target.z);
      mesh.scale.set(fade * 2.1, 1, fade * 2.1);
    },
  };
}
