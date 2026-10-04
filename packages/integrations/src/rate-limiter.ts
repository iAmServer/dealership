/**
 * Spaces calls to an external system (Stage 11.1): at most `perSecond` starts per
 * second, in order. One per provider client, so a sync never exceeds the
 * partner's published limit.
 */
export class RateLimiter {
  private next = 0;

  constructor(
    private readonly perSecond: number,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  async acquire(): Promise<void> {
    const interval = 1000 / this.perSecond;
    const at = Math.max(this.now(), this.next);
    this.next = at + interval;
    const wait = at - this.now();
    if (wait > 0) await this.sleep(wait);
  }
}
