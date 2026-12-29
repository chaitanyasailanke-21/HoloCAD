// Puts the MediaPipe engine, hand model and solid-geometry engine inside this project so the app never
// needs a CDN. Runs automatically before `npm run dev` and `npm run build`.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wasmFrom = path.join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmTo = path.join(root, 'public/mediapipe/wasm');
const modelTo = path.join(root, 'public/models/hand_landmarker.task');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const MODEL_SHA256 = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1';

const sizeOf = (file) => stat(file).then((s) => s.size, () => -1);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

await mkdir(wasmTo, { recursive: true });
await mkdir(path.dirname(modelTo), { recursive: true });

// "module" files are for the Web Worker; the plain ones for the main-thread fallback.
for (const name of ['vision_wasm_module_internal', 'vision_wasm_internal']) {
  for (const ext of ['js', 'wasm']) {
    const from = path.join(wasmFrom, `${name}.${ext}`);
    const to = path.join(wasmTo, `${name}.${ext}`);
    if ((await sizeOf(from)) !== (await sizeOf(to))) await copyFile(from, to);
  }
}

const solidTo = path.join(root, 'public/manifold');
const solidFrom = path.join(root, 'node_modules/manifold-3d/manifold.wasm');
await mkdir(solidTo, { recursive: true });
if ((await sizeOf(solidFrom)) !== (await sizeOf(path.join(solidTo, 'manifold.wasm')))) await copyFile(solidFrom, path.join(solidTo, 'manifold.wasm'));

const existing = await readFile(modelTo).catch(() => null);
if (!existing || sha256(existing) !== MODEL_SHA256) {
  console.log('Downloading the hand model (about 8 MB, one time only)...');
  const response = await fetch(MODEL_URL);
  if (!response.ok) throw new Error(`Model download failed: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== MODEL_SHA256) throw new Error('Downloaded hand model failed its integrity check.');
  await writeFile(modelTo, bytes);
}
console.log('Engine files ready (served locally).');
