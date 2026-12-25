import { Injectable } from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { RetryOnce } from "@repo/core/libs/async/retry-once";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

const BUSY_RETRY = { unsaidMs: 5_000, ceilingMs: 120_000 };

export type SyncWork = (orgId: string) => Promise<void>;

interface Runner {
  readonly run: CoalescedRun;
  readonly busy: RetryOnce;
  latest: Promise<void>;
}

@Injectable()
export class SyncRunnersService {
  private readonly logger: LoggerPort;
  private readonly runners = new Map<string, Runner>();
  private work: SyncWork | null = null;
  private closed = false;

  public constructor(logging: LoggingService) {
    this.logger = logging.child({ context: "sync" });
  }

  public get isClosed(): boolean {
    return this.closed;
  }

  public serve(work: SyncWork): void {
    this.work = work;
  }

  public wake(orgId: string): Promise<void> {
    if (this.closed) {
      return Promise.resolve();
    }
    const runner = this.runnerOf(orgId);
    runner.busy.triggered();
    runner.latest = runner.run.run().catch((error: unknown) => {
      this.logger.warn("the sync engine could not run", { err: error });
    });
    return runner.latest;
  }

  public refused(orgId: string, retryAfterMs: number | null): void {
    this.runners.get(orgId)?.busy.refused(retryAfterMs);
  }

  public async remove(orgId: string): Promise<void> {
    const runner = this.runners.get(orgId);
    if (runner === undefined) {
      return;
    }
    let awaited: Promise<void> | null = null;
    while (awaited !== runner.latest) {
      runner.busy.stop();
      awaited = runner.latest;
      await awaited;
    }
    runner.busy.stop();
    if (this.runners.get(orgId) === runner) {
      this.runners.delete(orgId);
    }
  }

  public async close(): Promise<void> {
    this.closed = true;
    const runners = [...this.runners.values()];
    for (const runner of runners) {
      runner.busy.stop();
    }
    await Promise.all(runners.map((runner) => runner.latest));
  }

  private runnerOf(orgId: string): Runner {
    const known = this.runners.get(orgId);
    if (known !== undefined) {
      return known;
    }
    const runner: Runner = {
      run: new CoalescedRun(() => this.runFor(orgId)),
      busy: new RetryOnce(() => {
        void this.wake(orgId);
      }, BUSY_RETRY),
      latest: Promise.resolve(),
    };
    this.runners.set(orgId, runner);
    return runner;
  }

  private runFor(orgId: string): Promise<void> {
    if (this.closed || this.work === null) {
      return Promise.resolve();
    }
    return this.work(orgId);
  }
}
