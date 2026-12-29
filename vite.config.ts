import { defineConfig } from 'vitest/config';

// The browser enforces this policy: the app may only talk to its own address.
// It stops MediaPipe's built-in usage metrics from being sent to Google.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: mediastream:",
  "worker-src 'self' blob:",
  "connect-src 'self' blob: data:",
].join('; ');
const headers = {
  'Content-Security-Policy': csp,
  // Browsers only allow several processor threads, which speech recognition needs, on an isolated page.
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  server: { host: 'localhost', port: 5280, strictPort: true, headers },
  preview: { host: 'localhost', port: 5281, strictPort: true, headers },
  worker: { format: 'es' },
  optimizeDeps: {
    include: [
      '@mediapipe/tasks-vision', 'three', 'manifold-3d', 'eecircuit-engine', '@huggingface/transformers',
      'three/addons/controls/OrbitControls.js', 'three/addons/controls/TransformControls.js', 'three/addons/utils/BufferGeometryUtils.js',
      ...['EffectComposer', 'RenderPass', 'UnrealBloomPass', 'OutputPass'].map((name) => `three/addons/postprocessing/${name}.js`),
      ...['GLTF', 'OBJ', 'PLY'].map((name) => `three/addons/exporters/${name}Exporter.js`), ...['GLTF', 'OBJ', 'PLY', 'STL'].map((name) => `three/addons/loaders/${name}Loader.js`),
    ],
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  plugins: [
    {
      // The same policy travels with the built page, whatever server hosts it.
      name: 'holocad-csp',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
      ],
    },
  ],
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
