import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { matrixOf } from '../core/math3';
import type { Entity, Project, SolidMesh, Vec3 } from '../core/model';
import { vec } from '../core/math3';
import { piecesOf, placementOf } from './entityGeometry';

/**
 * Solid operations by the Manifold library: joining, cutting and intersecting always
 * give a closed, printable mesh. Curves are approximated by flat faces.
 */
let loading: Promise<ManifoldToplevel> | null = null;

export function loadKernel(): Promise<ManifoldToplevel> {
  loading ??= (async () => {
    const { default: create } = await import('manifold-3d');
    const options = typeof location === 'undefined' ? undefined : { locateFile: () => new URL('/manifold/manifold.wasm', location.origin).href };
    const kernel = await create(options as Parameters<typeof create>[0]);
    kernel.setup();
    return kernel;
  })();
  loading.catch(() => (loading = null));
  return loading;
}

export type BooleanKind = 'union' | 'difference' | 'intersection';

function toManifold(kernel: ManifoldToplevel, geometry: THREE.BufferGeometry, transform: THREE.Matrix4): Manifold {
  const plain = new THREE.BufferGeometry();
  plain.setAttribute('position', geometry.getAttribute('position').clone());
  if (geometry.index) plain.setIndex(geometry.index.clone());
  // Corners are joined first: after moving, rounding can pull equal corners apart.
  const welded = mergeVertices(plain, 1e-4);
  welded.applyMatrix4(transform);
  const index = welded.getIndex()!.array;
  const flip = transform.determinant() < 0;
  const triangles: number[] = [];
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
    if (a !== b && b !== c && a !== c) triangles.push(a, flip ? c : b, flip ? b : c);
  }
  const mesh = new kernel.Mesh({ numProp: 3, vertProperties: new Float32Array(welded.getAttribute('position').array), triVerts: new Uint32Array(triangles) });
  mesh.merge();
  return new kernel.Manifold(mesh);
}

/** One clean solid for an entity: all its pieces joined, in world position. */
export function entitySolid(kernel: ManifoldToplevel, entity: Entity, project: Project): Manifold {
  const at = placementOf(entity, project);
  const transform = matrixOf(at.position, at.rotation, entity.mirrored);
  const pieces = piecesOf(entity, project).map(({ geometry }) => toManifold(kernel, geometry, transform));
  if (pieces.length === 0) throw new Error(`${entity.name} has no solid shape.`);
  return pieces.length === 1 ? pieces[0] : kernel.Manifold.union(pieces);
}

export function solidToGeometry(solid: Manifold): THREE.BufferGeometry {
  const mesh = solid.getMesh();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mesh.vertProperties), 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(mesh.triVerts), 1));
  return geometry;
}

export interface BooleanResult {
  readonly solid: SolidMesh;
  /** World position of the new part's own centre. */
  readonly center: Vec3;
  readonly volume: number;
}

/** Combines entities. For "difference" the first is kept and the others are cut away. */
export async function combine(kind: BooleanKind, entities: readonly Entity[], project: Project): Promise<BooleanResult> {
  const kernel = await loadKernel();
  const solids = entities.map((entity) => entitySolid(kernel, entity, project));
  const [first, ...rest] = solids;
  const result = kind === 'union' ? kernel.Manifold.union(solids)
    : kind === 'difference' ? kernel.Manifold.difference(solids) : kernel.Manifold.intersection(solids);
  if (result.isEmpty()) {
    throw new Error(kind === 'intersection' ? 'These parts do not overlap, so nothing would be left.' : 'Nothing would be left after this cut.');
  }
  if (kind === 'difference' && Math.abs(result.volume() - first.volume()) < 1e-3 && rest.length > 0) {
    throw new Error('The cutting part does not touch the first part.');
  }
  const { min, max } = result.boundingBox();
  const center = vec((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  const mesh = result.getMesh();
  const positions = Array.from(mesh.vertProperties, (value, i) => Math.round((value - center[i % 3]) * 1e4) / 1e4);
  const volume = result.volume();
  const output: BooleanResult = { solid: { positions, indices: Array.from(mesh.triVerts) }, center, volume };
  for (const solid of [...solids, result]) solid.delete();
  return output;
}

/** Volume in cubic millimetres, for mass estimates. */
export async function volumeOf(entity: Entity, project: Project): Promise<number> {
  const kernel = await loadKernel();
  const solid = entitySolid(kernel, entity, project);
  const volume = solid.volume();
  solid.delete();
  return volume;
}
