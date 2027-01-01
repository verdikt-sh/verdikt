import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { isBusy } from "@repo/core/modules/session/domain/session/session.types";
import {
  CONVERSATION_QUEUE_TIMINGS,
  type ConversationQueueTimings,
} from "@repo/core/modules/session/services/conversation-queue/conversation-queue.config";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";

interface QueuedStart<T> {
  signal: AbortSignal | null;
  runId: string | null;
  start: () => Promise<T>;
}

interface QueuedWait {
  runId: string | null;
  aborted: Promise<never>;
}

interface Abortion {
  aborted: Promise<never>;
  forget: () => void;
}

function abortionOf(signal: AbortSignal | null): Abortion {
  const { promise, reject } = Promise.withResolvers<never>();
  promise.catch(() => null);
  const abort = (): void => {
    reject(signal?.reason);
  };
  if (signal?.aborted === true) {
    abort();
  }
  signal?.addEventListener("abort", abort, { once: true });
  return {
    aborted: promise,
    forget: () => {
      signal?.removeEventListener("abort", abort);
    },
  };
}

async function wokenWithin(woken: Promise<void>, ms: number): Promise<void> {
  const { promise: late, resolve } = Promise.withResolvers<void>();
  const timer = setTimeout(resolve, ms);
  try {
    await Promise.race([woken, late]);
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class ConversationQueueService {
  private readonly queue = new KeyedQueue();
  private readonly logger: LoggerPort;
  private looked = Promise.withResolvers<void>();

  public constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly writer: SessionWriteService,
    private readonly processes: ProcessService,
    private readonly status: SessionStatusService,
    @Inject(CONVERSATION_QUEUE_TIMINGS)
    private readonly timings: ConversationQueueTimings,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session" });
  }

  public look(): void {
    const { looked } = this;
    this.looked = Promise.withResolvers<void>();
    looked.resolve();
  }

  public apart<T>(conversationId: string, work: () => Promise<T>): Promise<T> {
    return this.queue.run(conversationId, work);
  }

  public async start<T>(
    sessionId: string,
    { signal, runId, start }: QueuedStart<T>,
  ): Promise<T> {
    const { conversationId } = await this.writer.found(sessionId);
    if (this.isLive(sessionId)) {
      return start();
    }
    if (
      runId === null &&
      (await this.sharingLive(sessionId))?.isOn() === true
    ) {
      return start();
    }
    const { aborted, forget } = abortionOf(signal);
    try {
      return await Promise.race([
        this.queue.run(conversationId, async () => {
          signal?.throwIfAborted();
          await this.freed(sessionId, { runId, aborted });
          signal?.throwIfAborted();
          forget();
          return start();
        }),
        aborted,
      ]);
    } finally {
      forget();
    }
  }

  private async freed(
    sessionId: string,
    { runId, aborted }: QueuedWait,
  ): Promise<void> {
    let told = false;
    let idleSince: number | null = null;
    for (;;) {
      const woken = Promise.race([
        this.processes.changed(),
        this.status.moved(),
        this.looked.promise,
        aborted,
      ]);
      woken.catch(() => null);
      const running = await this.sharingLive(sessionId);
      if (running === null || (running.isOn() && runId === null)) {
        return;
      }
      if (!told) {
        told = true;
        this.logger.info("a session waits for the agent of its conversation", {
          runId,
          sessionId,
          runningSessionId: running.id,
        });
      }
      if (this.works(running)) {
        idleSince = null;
        await woken;
        continue;
      }
      idleSince ??= performance.now();
      const left = this.timings.idleMs - (performance.now() - idleSince);
      if (left <= 0) {
        return;
      }
      await wokenWithin(woken, left);
    }
  }

  private works(running: SessionAggregate): boolean {
    const { status } = this.status.markedStatusOf(running.id, running);
    return running.isOn() && isBusy(status);
  }

  private async sharingLive(
    sessionId: string,
  ): Promise<SessionAggregate | null> {
    const session = await this.writer.found(sessionId);
    if (!session.isOn()) {
      return null;
    }
    const sharing = await this.sessions.findEveryByTasks([session.taskId]);
    return (
      sharing.find(
        ({ id, conversationId }) =>
          id !== sessionId &&
          conversationId === session.conversationId &&
          this.isLive(id),
      ) ?? null
    );
  }

  private isLive(sessionId: string): boolean {
    return this.processes.isOwnerLive({ kind: "session", id: sessionId });
  }
}
