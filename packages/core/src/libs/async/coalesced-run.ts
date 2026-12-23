function ignore(): void {
  return undefined;
}

export class CoalescedRun {
  private running: Promise<void> | null = null;
  private pending: Promise<void> | null = null;

  public constructor(private readonly work: () => Promise<void>) {}

  public run(): Promise<void> {
    if (this.pending !== null) {
      return this.pending;
    }
    const running = this.running;
    if (running === null) {
      return this.start();
    }
    this.pending = running.then(ignore, ignore).then(() => {
      this.pending = null;
      return this.start();
    });
    return this.pending;
  }

  private start(): Promise<void> {
    const running = this.attempt().finally(() => {
      if (this.running === running) {
        this.running = null;
      }
    });
    this.running = running;
    return running;
  }

  private async attempt(): Promise<void> {
    await this.work();
  }
}
