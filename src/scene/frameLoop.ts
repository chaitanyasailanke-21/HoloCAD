/** Return true to ask for another frame. */
export type FrameTask = (now: number, dtMs: number) => boolean;

/** Runs frames only while something asks for them, so an idle app uses no GPU. */
export class FrameLoop {
  private handle = 0;
  private last = 0;
  private windowStart = 0;
  private windowFrames = 0;
  private fpsValue = 0;
  private readonly tasks: FrameTask[] = [];

  add(task: FrameTask): void {
    this.tasks.push(task);
  }

  request = (): void => {
    if (this.handle === 0) this.handle = requestAnimationFrame(this.run);
  };

  /** Frames per second while drawing; 0 when idle. */
  fps(now: number): number {
    return now - this.last > 500 ? 0 : this.fpsValue;
  }

  private run = (now: number): void => {
    this.handle = 0;
    const gap = now - this.last;
    const wasIdle = gap > 100;
    this.last = now;
    if (wasIdle) {
      this.windowStart = now;
      this.windowFrames = 0;
    } else {
      this.windowFrames++;
      const span = now - this.windowStart;
      if (span >= 500) {
        this.fpsValue = (this.windowFrames * 1000) / span;
        this.windowStart = now;
        this.windowFrames = 0;
      }
    }
    const dt = wasIdle ? 16 : gap;
    let more = false;
    for (let i = 0; i < this.tasks.length; i++) if (this.tasks[i](now, dt)) more = true;
    if (more) this.request();
  };
}
