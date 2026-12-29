import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import type { WorkspaceId } from '../core/model';
import { VISUAL } from '../visual';
import { createGroundGrid } from './groundGrid';

export const VIEWS = {
  front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0.0001], bottom: [0, -1, 0.0001], home: [0.55, 0.45, 0.8],
} as const;
export type ViewName = keyof typeof VIEWS;

const HOME_DISTANCE: Record<WorkspaceId, number> = { machine: 660, electronics: 260, architecture: 14000 };

/** Owns the renderer, cameras and lights. One scene unit is one millimetre. */
export class Viewport {
  readonly scene = new THREE.Scene();
  readonly perspective = new THREE.PerspectiveCamera(42, 1, 5, 20000);
  readonly orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, -100000, 100000);
  readonly renderer: THREE.WebGLRenderer;
  readonly controls: OrbitControls;
  readonly grid = createGroundGrid();
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = this.perspective;
  width = 1;
  height = 1;
  /** Called after each drawn frame, for labels that follow 3D points. */
  onDraw: (() => void) | null = null;
  private composer: EffectComposer | null = null;
  private loadingBloom = false;
  private bloomWanted = false;
  private readonly key = new THREE.DirectionalLight(0xffffff, 2.6);
  private readonly catcher: THREE.Mesh;
  private shadowSpan = 0;
  private dirty = true;
  private flight: { from: THREE.Vector3; to: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; start: number } | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly requestFrame: () => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.info.autoReset = false;
    this.renderer.domElement.className = 'viewport-canvas';
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.setAttribute('aria-label', '3D workspace');
    host.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(VISUAL.background);
    this.scene.add(new THREE.HemisphereLight(0xa8dcea, 0x2a4450, 2.6));
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    this.scene.add(this.key, this.key.target);
    this.catcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.45, depthWrite: false }));
    this.catcher.receiveShadow = true;
    this.scene.add(this.catcher, this.grid.mesh);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.18;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 200000;
    this.controls.minZoom = 0.01;
    this.controls.maxZoom = 400;
    this.controls.addEventListener('change', this.invalidate);
    this.setWorkspace('machine');

    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  /** Distance from the eye to the point being looked at. */
  get distance(): number {
    return this.perspective.position.distanceTo(this.controls.target);
  }

  get isOrthographic(): boolean {
    return this.camera === this.orthographic;
  }

  /** Millimetres covered by one screen pixel at the view centre. */
  get mmPerPixel(): number {
    return (2 * this.distance * Math.tan(THREE.MathUtils.degToRad(this.perspective.fov / 2))) / (this.height * (this.isOrthographic ? this.orthographic.zoom : 1));
  }

  /** Pixels covered by side panels. The scene is centred in what remains. */
  setInsets(left: number, right: number, top: number, bottom: number): void {
    this.insets = { left, right, top, bottom };
    this.invalidate();
  }
  private insets = { left: 0, right: 0, top: 0, bottom: 0 };

  setWorkspace(workspace: WorkspaceId): void {
    const [minor, major] = VISUAL.gridSteps[workspace];
    this.grid.setSteps(minor, major);
    this.home(workspace);
  }

  home(workspace: WorkspaceId): void {
    const distance = HOME_DISTANCE[workspace];
    this.flight = null;
    this.orthographic.zoom = 1;
    this.controls.target.set(0, distance * 0.05, 0);
    this.eye.copy(new THREE.Vector3(...VIEWS.home).normalize()).multiplyScalar(distance).add(this.controls.target);
    this.syncCameras();
    this.controls.update();
    this.invalidate();
  }

  /** Turns to a standard side, keeping the distance. */
  look(name: ViewName): void {
    const direction = new THREE.Vector3(...VIEWS[name]).normalize();
    this.fly(direction.multiplyScalar(this.distance).add(this.controls.target), this.controls.target.clone());
  }

  focus(box: THREE.Box3): void {
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 5);
    const distance = (radius / Math.sin(THREE.MathUtils.degToRad(this.perspective.fov / 2))) * Math.max(this.height / Math.max(120, this.height - this.insets.top - this.insets.bottom), this.height / Math.max(120, this.width - this.insets.left - this.insets.right)) * 1.05;
    const direction = this.eye.clone().sub(this.controls.target).normalize();
    this.orthographic.zoom = 1;
    this.fly(direction.multiplyScalar(distance).add(center), center);
  }

  setOrthographic(on: boolean): void {
    if (on === this.isOrthographic) return;
    const eye = this.eye.clone();
    this.camera = on ? this.orthographic : this.perspective;
    this.camera.position.copy(eye);
    this.controls.object = this.camera;
    this.syncCameras();
    this.controls.update();
    this.invalidate();
  }

  /** dx, dy are fractions of the screen. */
  orbit(dx: number, dy: number): void {
    const arm = this.eye.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(arm);
    spherical.theta -= dx * Math.PI * 1.4;
    spherical.phi = THREE.MathUtils.clamp(spherical.phi - dy * Math.PI, 0.02, Math.PI - 0.02);
    this.eye.setFromSpherical(spherical).add(this.controls.target);
    this.finishMove();
  }

  /** factor above 1 moves closer. */
  zoom(factor: number): void {
    if (this.isOrthographic) this.orthographic.zoom = THREE.MathUtils.clamp(this.orthographic.zoom * factor, 0.01, 400);
    else {
      const arm = this.eye.clone().sub(this.controls.target);
      arm.setLength(THREE.MathUtils.clamp(arm.length() / factor, this.controls.minDistance, this.controls.maxDistance));
      this.eye.copy(arm.add(this.controls.target));
    }
    this.finishMove();
  }

  pan(dx: number, dy: number): void {
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
    const shift = right.multiplyScalar(-dx * this.width * this.mmPerPixel).add(up.multiplyScalar(dy * this.height * this.mmPerPixel));
    this.eye.add(shift);
    this.controls.target.add(shift);
    this.finishMove();
  }

  /** Bloom is loaded only when a mode uses it. */
  setBloom(on: boolean): void {
    this.bloomWanted = on;
    if (on && !this.composer && !this.loadingBloom) void this.loadBloom();
    this.invalidate();
  }

  setShadows(on: boolean): void {
    this.key.castShadow = on;
    this.catcher.visible = on;
    this.invalidate();
  }

  setPixelRatio(limit: number): void {
    const ratio = Math.min(window.devicePixelRatio, limit);
    if (this.renderer.getPixelRatio() === ratio) return;
    this.renderer.setPixelRatio(ratio);
    this.composer?.setPixelRatio(ratio);
    this.invalidate();
  }

  /** Screen position, 0 to 1. Returns false when behind the camera. */
  toScreen(point: THREE.Vector3, out: THREE.Vector2): boolean {
    this.projected.copy(point).project(this.camera);
    out.set((this.projected.x + 1) / 2, (1 - this.projected.y) / 2);
    return this.projected.z < 1;
  }
  private readonly projected = new THREE.Vector3();

  invalidate = (): void => {
    this.dirty = true;
    this.requestFrame();
  };

  /** Frame task: draws only if something changed. */
  frame = (now: number): boolean => {
    const flying = this.stepFlight(now);
    const moving = this.controls.update();
    if (this.dirty) {
      this.dirty = false;
      this.syncCameras();
      this.renderer.info.reset();
      if (this.bloomWanted && this.composer) this.composer.render();
      else this.renderer.render(this.scene, this.camera);
      this.onDraw?.();
    }
    return moving || flying;
  };

  private get eye(): THREE.Vector3 {
    return this.camera.position;
  }

  private finishMove(): void {
    this.flight = null;
    this.controls.update();
    this.invalidate();
  }

  private fly(to: THREE.Vector3, toTarget: THREE.Vector3): void {
    this.flight = { from: this.eye.clone(), to, fromTarget: this.controls.target.clone(), toTarget, start: performance.now() };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.flight.start = -1e6;
    this.invalidate();
  }

  private stepFlight(now: number): boolean {
    const { flight } = this;
    if (!flight) return false;
    const t = Math.min(1, Math.max(0, (now - flight.start) / 260));
    const ease = 1 - (1 - t) ** 3;
    this.eye.lerpVectors(flight.from, flight.to, ease);
    this.controls.target.lerpVectors(flight.fromTarget, flight.toTarget, ease);
    if (t >= 1) this.flight = null;
    this.dirty = true;
    return t < 1;
  }

  /** Keeps both cameras together and fits clipping, grid and shadows to the current scale. */
  private syncCameras(): void {
    const { target } = this.controls;
    const other = this.isOrthographic ? this.perspective : this.orthographic;
    other.position.copy(this.eye);
    other.quaternion.copy(this.camera.quaternion);
    const distance = this.distance;
    this.perspective.near = Math.max(0.3, distance * 0.02);
    this.perspective.far = distance * 40 + 2000;
    const half = distance * Math.tan(THREE.MathUtils.degToRad(this.perspective.fov / 2));
    const aspect = this.width / this.height;
    Object.assign(this.orthographic, { left: -half * aspect, right: half * aspect, top: half, bottom: -half, near: -distance * 20, far: distance * 40 });
    this.perspective.aspect = aspect;
    const { left, right, top, bottom } = this.insets;
    for (const camera of [this.perspective, this.orthographic]) camera.setViewOffset(this.width, this.height, (right - left) / 2, (bottom - top) / 2, this.width, this.height);
    this.perspective.updateProjectionMatrix();
    this.orthographic.updateProjectionMatrix();
    const visible = distance / (this.isOrthographic ? this.orthographic.zoom : 1);
    this.grid.follow(target, visible);

    const span = 2 ** Math.ceil(Math.log2(Math.max(visible * 1.2, 50)));
    this.key.target.position.set(Math.round(target.x / span * 8) * span / 8, 0, Math.round(target.z / span * 8) * span / 8);
    this.key.position.set(span * 0.55, span, span * 0.45).add(this.key.target.position);
    if (span !== this.shadowSpan) {
      this.shadowSpan = span;
      const { camera } = this.key.shadow;
      Object.assign(camera, { left: -span, right: span, top: span, bottom: -span, near: span * 0.05, far: span * 3 });
      camera.updateProjectionMatrix();
      this.key.shadow.normalBias = span / 900;
      this.catcher.scale.set(span * 6, 1, span * 6);
    }
    this.catcher.position.set(target.x, -distance * 0.0003, target.z);
  }

  private async loadBloom(): Promise<void> {
    this.loadingBloom = true;
    const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
      import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'),
      import('three/addons/postprocessing/UnrealBloomPass.js'), import('three/addons/postprocessing/OutputPass.js'),
    ]);
    const composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(this.width, this.height, { type: THREE.HalfFloatType, samples: 4 }));
    composer.setPixelRatio(this.renderer.getPixelRatio());
    composer.setSize(this.width, this.height);
    const { strength, radius, threshold } = VISUAL.bloom;
    const render = new RenderPass(this.scene, this.camera);
    render.render = ((original) => (...args: Parameters<typeof original>) => {
      render.camera = this.camera;
      original.apply(render, args);
    })(render.render);
    composer.addPass(render);
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(this.width / 2, this.height / 2), strength, radius, threshold));
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.loadingBloom = false;
    this.invalidate();
  }

  private resize(): void {
    this.width = Math.max(1, this.host.clientWidth);
    this.height = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(this.width, this.height);
    this.composer?.setSize(this.width, this.height);
    this.invalidate();
  }
}
