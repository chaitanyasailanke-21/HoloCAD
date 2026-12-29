// OPTIONAL. Downloads the offline speech model (about 80 MB, once) into this project.
// Run with: npm run setup:voice
// After this, speech is recognised on your computer and no audio is ever uploaded.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'public/voice/models/whisper-base.en');
const engine = path.join(root, 'public/voice/ort');
const REVISION = '51eefc0af78b103839eda9e7e4f4186acc6517fe';
const BASE = `https://huggingface.co/onnx-community/whisper-base.en/resolve/${REVISION}/`;
const FILES = {
  'onnx/encoder_model_quantized.onnx': '6e8001198c490bbae018c0044f630c2915efb826bad957006ce36152d0ab2a10',
  'onnx/decoder_model_merged_quantized.onnx': 'dd4761a3f7add26afda3512abff4706920404c2517e85a9f2ff090b0c0987909',
  'config.json': null, 'generation_config.json': null, 'preprocessor_config.json': null,
  'tokenizer.json': null, 'tokenizer_config.json': null,
};

await mkdir(path.join(target, 'onnx'), { recursive: true });
await mkdir(engine, { recursive: true });
await Promise.all(Object.entries(FILES).map(async ([name, hash]) => {
  const file = path.join(target, name);
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const existing = await readFile(file).catch(() => null);
  if (existing && (!hash || sha(existing) === hash)) return;
  console.log(`Downloading ${name}...`);
  const response = await fetch(BASE + name);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (hash && sha(bytes) !== hash) throw new Error(`${name} failed its integrity check`);
  await writeFile(file, bytes);
}));
for (const name of ['ort-wasm-simd-threaded.jsep', 'ort-wasm-simd-threaded.asyncify', 'ort-wasm-simd-threaded']) {
  for (const ext of ['mjs', 'wasm']) {
    await copyFile(path.join(root, 'node_modules/onnxruntime-web/dist', `${name}.${ext}`), path.join(engine, `${name}.${ext}`));
  }
}
await writeFile(path.join(root, 'public/voice/ready.json'), JSON.stringify({ model: 'whisper-base.en', revision: REVISION }));
console.log('Offline voice recognition is ready.');
