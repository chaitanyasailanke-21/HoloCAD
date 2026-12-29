/** Counts how many times per second something happens. */
export class RateMeter {
  private readonly times = new Float64Array(32);
  private next = 0;
  private filled = 0;

  mark(now: number): void {
    this.times[this.next] = now;
    this.next = (this.next + 1) % this.times.length;
    this.filled = Math.min(this.filled + 1, this.times.length);
  }

  reset(): void {
    this.next = this.filled = 0;
  }

  get samples(): number {
    return this.filled;
  }

  /** Events per second, or 0 if nothing happened in the last second. */
  rate(now: number): number {
    if (this.filled < 2) return 0;
    const size = this.times.length;
    const newest = this.times[(this.next + size - 1) % size];
    const oldest = this.times[(this.next + size - this.filled) % size];
    return now - newest > 1000 || newest <= oldest ? 0 : ((this.filled - 1) * 1000) / (newest - oldest);
  }
}
