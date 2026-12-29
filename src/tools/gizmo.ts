import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { fromVector } from '../core/math3';
import type { ProjectStore } from '../core/store';
import { movable, type AxisName } from '../geometry/transforms';
import type { Viewport } from '../scene/viewport';
import { VISUAL } from '../visual';
import { TransformSession } from './transformSession';

export type GizmoMode = 'move' | 'turn' | 'size';

/** Coloured handles on the selection for exact moves, turns and stretches with the mouse. */
export class Gizmo {
  /** What the running drag is doing, for the on-screen readout. */
  readout = '';
  private readonly controls: TransformControls;
  private readonly proxy = new THREE.Object3D();
  private session: TransformSession | null = null;
  private readonly start = new THREE.Vector3();
  private wanted = true;
  private currentMode: GizmoMode = 'move';

  constructor(private readonly viewport: Viewport, private readonly store: ProjectStore, private readonly snapping: () => boolean) {
    this.controls = new TransformControls(viewport.camera, viewport.renderer.domElement);
    this.controls.setSpace('world');
    this.controls.setSize(0.75);
    this.controls.setColors(...VISUAL.handles);
    viewport.scene.add(this.proxy, this.controls.getHelper());
    this.controls.attach(this.proxy);
    this.controls.addEventListener('change', viewport.invalidate);
    this.controls.addEventListener('dragging-changed', (event) => (event.value ? this.begin() : this.end()));
    this.controls.addEventListener('objectChange', () => this.update());
    store.onProject(() => this.place());
    store.onSelection(() => this.place());
    this.mode = 'move';
    this.place();
  }

  get mode(): GizmoMode {
    return this.currentMode;
  }

  set mode(mode: GizmoMode) {
    this.currentMode = mode;
    this.controls.setMode(mode === 'move' ? 'translate' : mode === 'turn' ? 'rotate' : 'scale');
    this.place();
  }

  set enabled(on: boolean) {
    this.wanted = on;
    this.place();
  }

  /** True when a press would grab a handle instead of the scene. */
  get busy(): boolean {
    return this.session !== null || (this.controls.enabled && this.controls.axis !== null);
  }

  cancel(): boolean {
    if (!this.session) return false;
    this.session.cancel();
    this.session = null;
    this.readout = '';
    this.controls.reset();
    this.place();
    return true;
  }

  private place(): void {
    if (this.session) return;
    this.controls.camera = this.viewport.camera;
    const items = movable(this.store.project, this.store.selection);
    const show = this.wanted && items.length > 0;
    this.controls.enabled = show;
    this.controls.getHelper().visible = show;
    if (!show) {
      this.controls.axis = null;
      return;
    }
    this.proxy.position.set(...new TransformSession(this.store).pivot);
    this.proxy.rotation.set(0, 0, 0);
    this.proxy.scale.set(1, 1, 1);
    this.viewport.invalidate();
  }

  private begin(): void {
    this.session = new TransformSession(this.store);
    this.start.copy(this.proxy.position);
    this.viewport.controls.enabled = false;
    const snap = this.snapping();
    this.controls.setTranslationSnap(snap ? 1 : null);
    this.controls.setRotationSnap(snap ? THREE.MathUtils.degToRad(5) : null);
    this.controls.setScaleSnap(null);
    if (this.currentMode === 'size' && !this.session.resizable) this.readout = 'Fixed real size';
  }

  private update(): void {
    const { session } = this;
    if (!session) return;
    const axis = this.controls.axis ?? '';
    const single = /^[XYZ]$/.test(axis) ? (axis.toLowerCase() as AxisName) : null;
    if (this.currentMode === 'move') {
      const move = this.proxy.position.clone().sub(this.start);
      session.update({ move: fromVector(move) });
      this.readout = ['X', 'Y', 'Z'].map((name, i) => [name, move.getComponent(i)] as const).filter(([, value]) => Math.abs(value) > 0.01).map(([name, value]) => `${name} ${value > 0 ? '+' : ''}${value.toFixed(1)} mm`).join('  ');
    } else if (this.currentMode === 'turn') {
      if (!single) return;
      const angle = THREE.MathUtils.radToDeg(this.proxy.rotation[single]);
      // The proxy turns about one world axis, so the angle comes straight from the quaternion.
      const { quaternion: q } = this.proxy;
      const degrees = THREE.MathUtils.radToDeg(2 * Math.atan2(q[single], q.w));
      const shown = Number.isFinite(degrees) ? ((degrees + 540) % 360) - 180 : angle;
      session.update({ axis: single, degrees: shown });
      this.readout = `${shown.toFixed(0)}° around ${single.toUpperCase()}`;
    } else if (session.resizable) {
      const factor = Math.max(0.02, single ? this.proxy.scale[single] : Math.max(this.proxy.scale.x, 0.02));
      try {
        session.update(single ? { factor, stretch: single } : { factor });
        this.readout = `${Math.round(factor * 100)}%`;
      } catch {
        this.readout = 'At its size limit';
      }
    }
  }

  private end(): void {
    const { session } = this;
    this.session = null;
    this.viewport.controls.enabled = true;
    session?.commit({ move: 'Move', turn: 'Rotate', size: 'Resize' }[this.currentMode]);
    this.readout = '';
    this.place();
  }
}
