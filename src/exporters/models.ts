import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { matrixOf } from '../core/math3';
import type { Project } from '../core/model';
import { placementOf } from '../geometry/entityGeometry';
import { entitySolid, loadKernel, solidToGeometry } from '../geometry/kernel';
import { materialOf } from '../parts/materials';
import { buildSurface } from '../scene/entityLayer';

export type ModelFormat = 'glb' | 'gltf' | 'stl' | 'obj' | 'ply';
export interface ModelFile { readonly bytes: Uint8Array<ArrayBuffer>; readonly note: string }

const visible = (project: Project, ids: ReadonlySet<string> | null) =>
  project.entities.filter((entity) => !entity.hidden && (!ids || ids.has(entity.id)));

/** A plain copy of the design, free of view-only effects. */
export function modelGroup(project: Project, ids: ReadonlySet<string> | null = null): THREE.Group {
  const group = new THREE.Group();
  group.name = project.name;
  for (const entity of visible(project, ids)) {
    const material = materialOf(entity.material);
    const mesh = new THREE.Mesh(
      buildSurface(entity, project),
      new THREE.MeshStandardMaterial({ name: material.name, vertexColors: true, metalness: material.metalness, roughness: material.roughness }),
    );
    mesh.name = entity.name;
    const at = placementOf(entity, project);
    const matrix = matrixOf(at.position, at.rotation, false);
    // Mirrored shapes are baked in, because some programs mishandle negative scales.
    if (entity.mirrored) {
      mesh.geometry = mesh.geometry.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
      flip(mesh.geometry);
    }
    matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
    group.add(mesh);
  }
  group.updateMatrixWorld(true);
  return group;
}

function flip(geometry: THREE.BufferGeometry): void {
  for (const attribute of Object.values(geometry.attributes)) {
    const { array, itemSize } = attribute as THREE.BufferAttribute;
    for (let i = 0; i < array.length; i += itemSize * 3) {
      for (let k = 0; k < itemSize; k++) [array[i + itemSize + k], array[i + itemSize * 2 + k]] = [array[i + itemSize * 2 + k], array[i + itemSize + k]];
    }
  }
}

const encode = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

/** STL for 3D printing: all parts joined into watertight solids, in mm, with Z up. */
export async function exportStl(project: Project, ids: ReadonlySet<string> | null = null): Promise<Uint8Array<ArrayBuffer>> {
  const kernel = await loadKernel();
  const solids = visible(project, ids).map((entity) => entitySolid(kernel, entity, project));
  if (!solids.length) throw new Error('There is nothing visible to export.');
  const joined = kernel.Manifold.union(solids);
  const geometry = solidToGeometry(joined).rotateX(Math.PI / 2);
  for (const solid of [...solids, joined]) solid.delete();
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex()!;
  const count = index.count / 3;
  const view = new DataView(new ArrayBuffer(84 + count * 50));
  new Uint8Array(view.buffer).set(encode('HoloCAD binary STL, millimetres, Z up'));
  view.setUint32(80, count, true);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const normal = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    [a, b, c].forEach((corner, k) => corner.fromBufferAttribute(position, index.getX(i * 3 + k)));
    new THREE.Triangle(a, b, c).getNormal(normal);
    [normal, a, b, c].forEach((v, k) => v.toArray().forEach((value, j) => view.setFloat32(84 + i * 50 + k * 12 + j * 4, value, true)));
  }
  return new Uint8Array(view.buffer);
}

/** Makes the file, then opens it again to prove it can be read. */
export async function exportModel(project: Project, format: ModelFormat, ids: ReadonlySet<string> | null = null): Promise<ModelFile> {
  if (visible(project, ids).length === 0) throw new Error('There is nothing visible to export.');
  let bytes: Uint8Array<ArrayBuffer>;
  if (format === 'stl') bytes = await exportStl(project, ids);
  else {
    const group = modelGroup(project, ids);
    if (format === 'glb' || format === 'gltf') {
      const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
      const root = new THREE.Scene();
      // glTF is always in metres.
      group.scale.setScalar(0.001);
      root.add(group);
      root.updateMatrixWorld(true);
      const result = await new GLTFExporter().parseAsync(root, { binary: format === 'glb' });
      bytes = result instanceof ArrayBuffer ? new Uint8Array(result) : encode(JSON.stringify(result));
    } else if (format === 'obj') {
      const { OBJExporter } = await import('three/addons/exporters/OBJExporter.js');
      bytes = encode(`# HoloCAD, millimetres, Y up\n${new OBJExporter().parse(group)}`);
    } else {
      const { PLYExporter } = await import('three/addons/exporters/PLYExporter.js');
      group.traverse((node) => node instanceof THREE.Mesh && (node.geometry = mergeVertices(node.geometry)));
      const result = new PLYExporter().parse(group, () => {}, { binary: true });
      if (!result) throw new Error('The PLY file could not be made.');
      bytes = typeof result === 'string' ? encode(result) : new Uint8Array(result);
    }
  }
  return { bytes, note: await verify(bytes, format) };
}

async function verify(bytes: Uint8Array<ArrayBuffer>, format: ModelFormat): Promise<string> {
  let triangles = 0;
  const box = new THREE.Box3();
  const count = (geometry: THREE.BufferGeometry, matrix?: THREE.Matrix4): void => {
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
    geometry.computeBoundingBox();
    box.union(matrix ? geometry.boundingBox!.clone().applyMatrix4(matrix) : geometry.boundingBox!);
  };
  const { buffer } = bytes;
  if (format === 'stl') count(new (await import('three/addons/loaders/STLLoader.js')).STLLoader().parse(buffer));
  else if (format === 'ply') count(new (await import('three/addons/loaders/PLYLoader.js')).PLYLoader().parse(buffer));
  else {
    const root = format === 'obj'
      ? new (await import('three/addons/loaders/OBJLoader.js')).OBJLoader().parse(new TextDecoder().decode(bytes))
      : (await new (await import('three/addons/loaders/GLTFLoader.js')).GLTFLoader().parseAsync(format === 'glb' ? buffer : new TextDecoder().decode(bytes), '')).scene;
    root.updateMatrixWorld(true);
    root.traverse((node) => node instanceof THREE.Mesh && count(node.geometry, node.matrixWorld));
  }
  if (triangles < 1 || box.isEmpty()) throw new Error('The exported file could not be read back, so it was not saved.');
  return `Checked: reopened with ${Math.round(triangles).toLocaleString('en')} triangles`;
}
