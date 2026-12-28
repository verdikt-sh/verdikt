import { Injectable } from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { Nudge } from "@repo/core/libs/async/nudge";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { SyncRun } from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";

export type SyncWork = (run: SyncRun) => Promise<void>;

interface Runner {
  readonly run: CoalescedRun;
  readonly nudge: Nudge;
  current: AbortController;
  latest: Promise<void>;
}

function stop(runner: Runner): void {
  runner.current.abort();
  runner.nudge.ring();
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
    runner.latest = runner.run.run().catch((error: unknown) => {
      this.logger.warn("the sync engine could not run", { err: error });
    });
    runner.nudge.ring();
    return runner.latest;
  }

  public async remove(orgId: string): Promise<void> {
    const runner = this.runners.get(orgId);
    if (runner === undefined) {
      return;
    }
    stop(runner);
    let awaited: Promise<void> | null = null;
    while (awaited !== runner.latest) {
      awaited = runner.latest;
      await awaited;
    }
    if (this.runners.get(orgId) === runner) {
      this.runners.delete(orgId);
    }
  }

  public async close(): Promise<void> {
    this.closed = true;
    const runners = [...this.runners.values()];
    for (const runner of runners) {
      stop(runner);
    }
    await Promise.all(runners.map((runner) => runner.latest));
  }

  private runnerOf(orgId: string): Runner {
    const known = this.runners.get(orgId);
    if (known !== undefined) {
      return known;
    }
    const runner: Runner = {
      run: new CoalescedRun(() => this.runFor(orgId, runner)),
      nudge: new Nudge(),
      current: new AbortController(),
      latest: Promise.resolve(),
    };
    this.runners.set(orgId, runner);
    return runner;
  }

  private async runFor(orgId: string, runner: Runner): Promise<void> {
    if (this.closed || this.work === null) {
      return;
    }
    runner.current = new AbortController();
    const { signal } = runner.current;
    await this.work({ orgId, signal, nudge: runner.nudge });
  }
}
