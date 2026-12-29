export interface OneEuroOptions {
  readonly minCutoff: number;
  readonly beta: number;
  readonly dCutoff: number;
}

const alpha = (cutoff: number, dt: number): number => {
  const r = 2 * Math.PI * cutoff * dt;
  return r / (r + 1);
};

/**
 * One Euro filter for a fixed number of values: heavy smoothing when they barely
 * change, light smoothing when they move fast. Allocates nothing after creation.
 */
export class OneEuroFilter {
  private readonly value: Float64Array;
  private readonly speed: Float64Array;
  private lastTime = -1;

  constructor(
    private readonly size: number,
    private readonly options: OneEuroOptions,
  ) {
    this.value = new Float64Array(size);
    this.speed = new Float64Array(size);
  }

  reset(): void {
    this.lastTime = -1;
  }

  /** Smooths `data` in place. Time is in milliseconds. */
  apply(data: { [index: number]: number }, timeMs: number): void {
    const { minCutoff, beta, dCutoff } = this.options;
    if (this.lastTime < 0) {
      for (let i = 0; i < this.size; i++) {
        this.value[i] = data[i];
        this.speed[i] = 0;
      }
      this.lastTime = timeMs;
      return;
    }
    const dt = Math.max((timeMs - this.lastTime) / 1000, 0.001);
    this.lastTime = timeMs;
    const speedAlpha = alpha(dCutoff, dt);
    for (let i = 0; i < this.size; i++) {
      const rawSpeed = (data[i] - this.value[i]) / dt;
      this.speed[i] += speedAlpha * (rawSpeed - this.speed[i]);
      this.value[i] += alpha(minCutoff + beta * Math.abs(this.speed[i]), dt) * (data[i] - this.value[i]);
      data[i] = this.value[i];
    }
  }
}
