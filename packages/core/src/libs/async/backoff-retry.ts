export interface BackoffRetryOptions {
  firstMs: number;
  ceilingMs: number;
}

export class BackoffRetry {
  private timer: NodeJS.Timeout | null = null;
  private nextMs: number;
  private disposed = false;

  public constructor(
    private readonly retry: () => void,
    private readonly options: BackoffRetryOptions,
  ) {
    this.nextMs = options.firstMs;
  }

  public failed(): void {
    if (this.timer !== null || this.disposed) {
      return;
    }
    const delay = this.nextMs;
    this.nextMs = Math.min(delay * 2, this.options.ceilingMs);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.retry();
    }, delay);
    this.timer.unref();
  }

  public succeeded(): void {
    this.stop();
    this.nextMs = this.options.firstMs;
  }

  public dispose(): void {
    this.disposed = true;
    this.stop();
  }

  private stop(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
