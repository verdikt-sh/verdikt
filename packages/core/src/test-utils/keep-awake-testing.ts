import { VersionedStream } from "@repo/core/libs/async/versioned-stream";
import { WatchedSet } from "@repo/core/libs/async/watched-set";
import { FakeClockAdapter } from "@repo/core/modules/clock/adapters/clock/fake-clock.adapter";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FakeKeepAwakeAdapter } from "@repo/core/modules/keep-awake/adapters/keep-awake/fake-keep-awake.adapter";
import {
  type KeepAwakeChoice,
  KeepAwakeService,
} from "@repo/core/modules/keep-awake/keep-awake.service";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { LiveScriptService } from "@repo/core/modules/script/services/live-script/live-script.service";
import type {
  SessionStatus,
  SessionStatusChanges,
} from "@repo/core/modules/session/session.service";

const SESSION = "session-1";

class FakeChoice implements KeepAwakeChoice {
  public readonly reads: PromiseWithResolvers<void>[] = [];
  public isHeld = false;
  public isWanted = false;

  public async get(): Promise<boolean> {
    const { isWanted } = this;
    if (this.isHeld) {
      const read = Promise.withResolvers<void>();
      this.reads.push(read);
      await read.promise;
    }
    return isWanted;
  }
}

class FakeStatuses {
  public watched = 0;
  private failure: Error | null = null;
  private readonly changes = new VersionedStream<SessionStatusChanges>({
    same: () => false,
  });

  public report(status: SessionStatus): void {
    this.changes.publish({
      changes: [
        { sessionId: SESSION, status, markedUnread: false, silent: false },
      ],
    });
  }

  public breakOn(failure: Error): void {
    this.failure = failure;
    this.report("working");
  }

  public async *watchStatuses({
    signal,
  }: {
    signal?: AbortSignal | undefined;
  }): AsyncGenerator<SessionStatusChanges> {
    this.watched += 1;
    try {
      for await (const { value } of this.changes.changes({
        after: 0,
        signal,
      })) {
        if (this.failure !== null) {
          throw this.failure;
        }
        yield value;
      }
    } finally {
      this.watched -= 1;
    }
  }
}

class FakeCalls {
  public isRunning = false;
  private readonly changes = new VersionedStream<null>({ same: () => false });

  public run(isRunning: boolean): void {
    this.isRunning = isRunning;
    this.changes.publish(null);
  }

  public isAnyCallRunning(): boolean {
    return this.isRunning;
  }

  public async *watchCalls({
    signal,
  }: {
    signal?: AbortSignal | undefined;
  }): AsyncGenerator<Record<string, never>> {
    const changes = this.changes.changes({
      after: this.changes.latest?.next ?? 0,
      signal,
    });
    while ((await changes.next()).done !== true) {
      yield {};
    }
  }
}

export interface KeepAwakeBed {
  computer: FakeKeepAwakeAdapter;
  clock: FakeClockAdapter;
  choice: FakeChoice;
  sessions: FakeStatuses;
  scripts: LiveScriptService;
  calls: FakeCalls;
  waits: WatchedSet<string>;
  held: WatchedSet<string>;
  logger: FakeLoggerAdapter;
  service: KeepAwakeService;
}

export function keepAwakeBed(): KeepAwakeBed {
  const computer = new FakeKeepAwakeAdapter();
  const clock = new FakeClockAdapter();
  const choice = new FakeChoice();
  const sessions = new FakeStatuses();
  const scripts = new LiveScriptService();
  const calls = new FakeCalls();
  const waits = new WatchedSet<string>();
  const held = new WatchedSet<string>();
  const logger = new FakeLoggerAdapter();
  const service = new KeepAwakeService(
    computer,
    choice,
    sessions,
    scripts,
    calls,
    {
      watchAwaitingAnswer: (options) => waits.watchFilled(options),
      watchHeld: (options) => held.watchFilled(options),
    },
    new ClockService(clock),
    new LoggingService(logger),
  );
  return {
    computer,
    clock,
    choice,
    sessions,
    scripts,
    calls,
    waits,
    held,
    logger,
    service,
  };
}
