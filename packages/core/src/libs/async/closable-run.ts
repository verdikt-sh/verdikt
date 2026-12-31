import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { inTime } from "@repo/core/libs/async/in-time";

export interface ClosableRunOptions {
  work: () => Promise<void>;
  onFailure: (error: unknown) => void;
}

export class ClosableRun {
  private readonly rounds: CoalescedRun;
  private closed = false;
  private latest: Promise<void> = Promise.resolve();

  public constructor(private readonly options: ClosableRunOptions) {
    this.rounds = new CoalescedRun(options.work);
  }

  public get isClosed(): boolean {
    return this.closed;
  }

  public run(): Promise<void> {
    if (this.closed) {
      return Promise.resolve();
    }
    this.latest = this.rounds.run().catch(this.options.onFailure);
    return this.latest;
  }

  public async close(waitMs: number): Promise<void> {
    this.closed = true;
    await inTime(this.latest, waitMs);
  }
}
