/** Microphone recording and offline recognition. Audio never leaves this page. */
export type VoiceState = 'off' | 'loading' | 'listening' | 'thinking';

const RATE = 16000;
const MAX_SECONDS = 15;
const SILENCE_MS = 1300;

export class VoiceInput {
  state: VoiceState = 'off';
  /** Current loudness, 0 to 1. */
  level = 0;
  /** True while a button or key is held: a pause in speech does not end the recording. */
  hold = false;
  private worker: Worker | null = null;
  private readonly waiting = new Map<number, { resolve(text: string): void; reject(error: Error): void }>();
  private nextId = 0;
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private context: AudioContext | null = null;
  private timer = 0;
  private cancelled = false;

  constructor(
    private readonly onState: () => void,
    private readonly onText: (text: string) => void,
    private readonly onProblem: (message: string) => void,
  ) {}

  /** `hold` keeps recording until stop(); otherwise a pause in speech ends it. */
  async start(hold = false): Promise<void> {
    if (this.state !== 'off') return;
    this.cancelled = false;
    this.hold = hold;
    this.set('loading');
    try {
      const ready = await fetch('/voice/ready.json').then((r) => r.ok && r.headers.get('content-type')?.includes('json'), () => false);
      if (!ready) throw new Error('Offline speech is not set up yet. Run "npm run setup:voice" once, then try again. You can type the same commands meanwhile.');
      // Load the model while the person is still talking.
      void this.recognise().catch(() => {});
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      if (this.cancelled) return this.close();
      this.record();
      this.set('listening');
    } catch (error) {
      this.close();
      const name = error instanceof DOMException ? error.name : '';
      this.onProblem(name === 'NotAllowedError' ? 'The microphone is blocked. Allow it from the icon in the address bar, or type commands instead.'
        : name === 'NotFoundError' ? 'No microphone was found. You can type commands instead.' : error instanceof Error ? error.message : String(error));
    }
  }

  /** Ends recording and recognises what was said. */
  stop(): void {
    if (this.recorder?.state === 'recording') this.recorder.stop();
    else if (this.state === 'loading') this.cancel();
  }

  /** Throws the recording away. */
  cancel(): void {
    this.cancelled = true;
    if (this.recorder?.state === 'recording') this.recorder.stop();
    this.close();
  }

  /** Recognises 16 kHz mono samples. Without samples it only loads the model. */
  recognise(audio?: Float32Array): Promise<string> {
    if (!this.worker) {
      this.worker = new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }: MessageEvent<{ id: number; text?: string; error?: string }>) => {
        const job = this.waiting.get(data.id);
        this.waiting.delete(data.id);
        if (data.error) job?.reject(new Error(data.error));
        else job?.resolve(data.text ?? '');
      };
      this.worker.onerror = () => {
        for (const job of this.waiting.values()) job.reject(new Error('The speech engine stopped.'));
        this.waiting.clear();
        this.worker = null;
      };
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.worker!.postMessage({ id, audio }, audio ? [audio.buffer] : []);
    });
  }

  private record(): void {
    const chunks: Blob[] = [];
    this.recorder = new MediaRecorder(this.stream!);
    this.recorder.ondataavailable = (event) => chunks.push(event.data);
    this.recorder.onstop = () => void this.finish(new Blob(chunks));
    this.recorder.start();

    this.context = new AudioContext();
    const analyser = this.context.createAnalyser();
    analyser.fftSize = 1024;
    this.context.createMediaStreamSource(this.stream!).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const started = performance.now();
    let lastLoud = 0;
    let floor = 0.01;
    this.timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const loudness = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
      const now = performance.now();
      // The quietest recent sound is treated as the room.
      floor = Math.min(floor * 1.01, Math.max(loudness, 0.002));
      this.level = Math.min(1, loudness * 9);
      if (loudness > Math.max(0.012, floor * 3)) lastLoud = now;
      this.onState();
      const quiet = !this.hold && lastLoud > 0 && now - lastLoud > SILENCE_MS;
      if (quiet || now - started > MAX_SECONDS * 1000) this.stop();
    }, 60);
  }

  private async finish(blob: Blob): Promise<void> {
    window.clearInterval(this.timer);
    this.release();
    if (this.cancelled) return this.set('off');
    this.set('thinking');
    try {
      const text = (await this.recognise(await toSamples(blob))).replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim();
      if (this.cancelled) return;
      if (text) this.onText(text);
      else this.onProblem('I did not hear any words. Try again, a little closer to the microphone.');
    } catch (error) {
      this.onProblem(`Speech could not be recognised. ${error instanceof Error ? error.message : ''}`.trim());
    } finally {
      this.set('off');
    }
  }

  private release(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.context?.close();
    this.stream = this.context = null;
    this.level = 0;
  }

  private close(): void {
    window.clearInterval(this.timer);
    this.release();
    this.set('off');
  }

  private set(state: VoiceState): void {
    this.state = state;
    this.onState();
  }
}

/** Any recording to 16 kHz mono samples. */
export async function toSamples(blob: Blob): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, 1, RATE);
  const decoded = await context.decodeAudioData(await blob.arrayBuffer());
  const mono = new Float32Array(decoded.length);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const channel = decoded.getChannelData(c);
    for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / decoded.numberOfChannels;
  }
  return mono;
}
