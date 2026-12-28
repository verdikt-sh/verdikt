import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { AgentEvent } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionStatusDomainService } from "@repo/core/modules/session/domain/services/session-status/session-status.domain-service";
import type {
  HookFacts,
  LiveStatus,
  MarkedStatus,
  SessionExit,
  SessionStatus,
  SettledStatusReport,
  StatusChange,
} from "@repo/core/modules/session/domain/session/session.types";
import {
  type QueuedSession,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";

export interface SessionStatusChange extends MarkedStatus {
  sessionId: string;
  silent: boolean;
}

export interface SessionStatusChanges {
  changes: SessionStatusChange[];
}

export interface WatchStatusesOptions {
  signal?: AbortSignal | undefined;
}

interface LatestStatus extends MarkedStatus {
  silent: boolean;
  change: number;
}

function freshLive(stored: MarkedStatus): LiveStatus {
  return {
    status: stored.status,
    markedUnread: stored.markedUnread,
    pending: [],
    tools: [],
    endAnnounced: false,
    starting: false,
  };
}

@Injectable()
export class SessionStatusService {
  private readonly lives = new Map<string, LiveStatus>();
  private readonly latest = new Map<string, LatestStatus>();
  private readonly silent = new Set<string>();
  private readonly toolQuestions = new Map<string, ReadonlySet<string>>();
  private changes = 0;
  private wake = Promise.withResolvers<void>();
  private viewedId: string | null = null;
  private readonly logger: LoggerPort;

  public constructor(
    private readonly rule: SessionStatusDomainService,
    private readonly writer: SessionWriteService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session" });
  }

  public moved(): Promise<void> {
    return this.wake.promise;
  }

  public markedStatusOf(sessionId: string, stored: MarkedStatus): MarkedStatus {
    const { status, markedUnread } = this.lives.get(sessionId) ?? stored;
    return {
      status: this.toolQuestions.has(sessionId) ? "needs-input" : status,
      markedUnread,
    };
  }

  public async current(queued: QueuedSession): Promise<SessionStatus> {
    const { sessionId } = queued;
    return (
      this.lives.get(sessionId)?.status ??
      (await this.writer.found(sessionId)).status
    );
  }

  public isAskedByTool(sessionId: string, questionId: string): boolean {
    return this.toolQuestions.get(sessionId)?.has(questionId) === true;
  }

  public async toolAsks(
    sessionId: string,
    { questionId, isOpen }: { questionId: string; isOpen: boolean },
  ): Promise<void> {
    const others = [...(this.toolQuestions.get(sessionId) ?? [])].filter(
      (id) => id !== questionId,
    );
    const open = new Set(isOpen ? [...others, questionId] : others);
    if (open.size === 0) {
      this.toolQuestions.delete(sessionId);
    } else {
      this.toolQuestions.set(sessionId, open);
    }
    this.changed(
      sessionId,
      this.lives.get(sessionId) ?? (await this.writer.found(sessionId)),
    );
  }

  public report(
    queued: QueuedSession,
    report: { event: AgentEvent; facts: HookFacts },
  ): Promise<SessionStatus> {
    return this.apply(queued, {
      kind: "report",
      ...report,
      viewed: queued.sessionId === this.viewedId,
    });
  }

  public startsWork(report: { event: AgentEvent; facts: HookFacts }): boolean {
    return this.rule.startsWork(report);
  }

  public started(queued: QueuedSession): Promise<SessionStatus> {
    return this.apply(queued, { kind: "started" });
  }

  public async keepStarted(
    queued: QueuedSession,
    { silent }: { silent: boolean },
  ): Promise<void> {
    try {
      await this.started(queued);
      this.hears(queued.sessionId, silent);
      await this.writer.write(queued, (session, at) => {
        session.start(at);
        session.consumePrompt(at);
        return true;
      });
    } catch (error) {
      this.logger.error("the start of a session could not be kept", {
        sessionId: queued.sessionId,
        err: error,
      });
    }
  }

  public exited(
    queued: QueuedSession,
    end: { exit: SessionExit | null; asked: boolean },
  ): Promise<SessionStatus> {
    return this.apply(queued, { kind: "exited", ...end });
  }

  public blocked(queued: QueuedSession): Promise<SessionStatus> {
    return this.apply(queued, { kind: "blocked" });
  }

  public wentOn(queued: QueuedSession): Promise<SessionStatus> {
    return this.apply(queued, { kind: "went-on" });
  }

  public settled(
    queued: QueuedSession,
    report: SettledStatusReport,
  ): Promise<SessionStatus> {
    return this.apply(
      queued,
      report === "idle"
        ? { kind: "interrupted" }
        : { kind: "replied", viewed: queued.sessionId === this.viewedId },
    );
  }

  public async view(sessionId: string | null, opened = false): Promise<void> {
    this.viewedId = sessionId;
    if (sessionId === null) {
      return;
    }
    try {
      await this.writer.run(sessionId, (queued) =>
        this.apply(queued, { kind: "viewed", opened }),
      );
    } catch (error) {
      if (!(error instanceof ArgumentInvalidException)) {
        throw error;
      }
    }
  }

  public async markUnread(sessionId: string): Promise<void> {
    await this.writer.run(sessionId, (queued) =>
      this.apply(queued, { kind: "marked-unread" }),
    );
  }

  public async *watch({
    signal,
  }: WatchStatusesOptions): AsyncGenerator<SessionStatusChanges> {
    const left = new Promise<void>((resolve) => {
      if (signal?.aborted === true) {
        resolve();
      }
      signal?.addEventListener(
        "abort",
        () => {
          resolve();
        },
        { once: true },
      );
    });
    let shown = 0;
    let first = true;
    for (;;) {
      const woken = this.wake.promise;
      const changes = [...this.latest]
        .filter(([, latest]) => latest.change > shown)
        .map(([sessionId, { status, markedUnread, silent }]) => ({
          sessionId,
          status,
          markedUnread,
          silent,
        }));
      shown = this.changes;
      if (first || changes.length > 0) {
        first = false;
        yield { changes };
      }
      await Promise.race([woken, left]);
      if (signal?.aborted === true) {
        return;
      }
    }
  }

  public isSilent(sessionId: string): boolean {
    return this.silent.has(sessionId);
  }

  private async apply(
    queued: QueuedSession,
    change: StatusChange,
  ): Promise<SessionStatus> {
    const { sessionId } = queued;
    const live =
      this.lives.get(sessionId) ??
      freshLive(await this.writer.found(sessionId));
    const next = this.rule.next(live, change);
    this.lives.set(sessionId, next);
    if (
      next.status !== live.status ||
      next.markedUnread !== live.markedUnread
    ) {
      this.changed(sessionId, next);
      const replyMoved = this.rule.replyMoved(live.status, next.status);
      await this.writer.write(queued, (session, at) => {
        const moved = session.mark(next.status, at);
        const markMoved = session.markUnread(next.markedUnread, at);
        if (replyMoved) {
          session.active(at);
        }
        return moved || markMoved || replyMoved;
      });
    }
    return next.status;
  }

  private hears(sessionId: string, silent: boolean): void {
    const live = this.lives.get(sessionId) ?? null;
    if (live === null || silent === this.silent.has(sessionId)) {
      return;
    }
    if (silent) {
      this.silent.add(sessionId);
    } else {
      this.silent.delete(sessionId);
    }
    this.changed(sessionId, live);
  }

  private changed(sessionId: string, live: MarkedStatus): void {
    this.changes += 1;
    this.latest.set(sessionId, {
      ...this.markedStatusOf(sessionId, live),
      silent: this.silent.has(sessionId),
      change: this.changes,
    });
    const woken = this.wake;
    this.wake = Promise.withResolvers<void>();
    woken.resolve();
  }
}
