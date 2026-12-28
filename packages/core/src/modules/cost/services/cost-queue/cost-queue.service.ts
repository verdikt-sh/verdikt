import { type BeforeApplicationShutdown, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

const SHUTDOWN_WAIT_MS = 5000;

@Injectable()
export class CostQueueService implements BeforeApplicationShutdown {
  private readonly logger: LoggerPort;
  private readonly tasks = new KeyedQueue();
  private readonly running = new Set<Promise<void>>();
  private lastAlone: Promise<void> = Promise.resolve();
  private closed = false;

  public constructor(logging: LoggingService) {
    this.logger = logging.child({ context: "cost" });
  }

  public isClosed(): boolean {
    return this.closed;
  }

  public run(
    taskIds: readonly string[] | (() => Promise<readonly string[]>),
    work: () => Promise<void>,
  ): Promise<void> {
    const { lastAlone } = this;
    return this.track(async () => {
      await lastAlone;
      await this.unlessClosed(async () => {
        const found = typeof taskIds === "function" ? await taskIds() : taskIds;
        await this.tasks.runAll(found, () => this.unlessClosed(work));
      });
    });
  }

  public runAtOnce(work: () => Promise<void>): Promise<void> {
    return this.track(work);
  }

  public runAlone(work: () => Promise<void>): Promise<void> {
    const before = [this.lastAlone, ...this.running];
    this.lastAlone = this.track(async () => {
      await Promise.all(before);
      await this.unlessClosed(work);
    });
    return this.lastAlone;
  }

  public async settled(): Promise<void> {
    while (this.running.size > 0) {
      await Promise.all(this.running);
    }
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    const { promise: late, resolve } = Promise.withResolvers<void>();
    const timer = setTimeout(resolve, SHUTDOWN_WAIT_MS);
    try {
      await Promise.race([this.settled(), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async unlessClosed(work: () => Promise<void>): Promise<void> {
    if (!this.isClosed()) {
      await work();
    }
  }

  private track(work: () => Promise<void>): Promise<void> {
    const run = work()
      .catch((error: unknown) => {
        this.logger.error("what the agents cost could not be recorded", {
          err: error,
        });
      })
      .finally(() => {
        this.running.delete(run);
      });
    this.running.add(run);
    return run;
  }
}
