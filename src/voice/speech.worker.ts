import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { blockOutsideNetwork } from '../tracking/networkGuard';

/** Turns recorded speech into text on this computer. Only local model files are allowed. */
blockOutsideNetwork();
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.useBrowserCache = false;
// A plain path: the library does not count a full address as a local model.
env.localModelPath = '/voice/models/';
const wasm = env.backends.onnx.wasm!;
wasm.wasmPaths = `${self.location.origin}/voice/ort/`;
// The development server cannot start extra threads: loading hangs there, so it uses one.
// Half the processor at most, so hand tracking and drawing keep running smoothly.
wasm.numThreads = import.meta.env.PROD && self.crossOriginIsolated ? Math.max(1, Math.min(4, Math.floor(navigator.hardwareConcurrency / 2))) : 1;

let engine: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

self.onmessage = async (event: MessageEvent<{ id: number; audio?: Float32Array }>) => {
  const { id, audio } = event.data;
  try {
    engine ??= pipeline('automatic-speech-recognition', 'whisper-base.en', { dtype: 'q8', device: 'wasm' }) as Promise<AutomaticSpeechRecognitionPipeline>;
    const run = await engine;
    const result = audio ? await run(audio, { max_new_tokens: 96 }) : { text: '' };
    self.postMessage({ id, text: (Array.isArray(result) ? result[0] : result).text });
  } catch (error) {
    engine = null;
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
