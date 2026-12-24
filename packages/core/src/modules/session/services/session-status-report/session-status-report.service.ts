import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import type {
  SessionStatus,
  SettledStatusReport,
  StatusReportState,
} from "@repo/core/modules/session/domain/session/session.types";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import {
  STATUS_REPORT_TIMINGS,
  type StatusReportTimings,
} from "@repo/core/modules/session/services/session-status-report/session-status-report.config";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import {
  type QueuedSession,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";

const STATUS_REPORT_EVENT = "StatusReport";

const BLOCKED_START_REQUEST =
  "Claude Code waits for an answer in its terminal before it starts";

@Injectable()
export class SessionStatusReportService {
  private readonly logger: LoggerPort;
  private readonly waiting = new Map<string, NodeJS.Timeout>();
  private stopped = false;

  public constructor(
    private readonly status: SessionStatusService,
    private readonly writer: SessionWriteService,
    private readonly log: SessionEventLogService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    @Inject(STATUS_REPORT_TIMINGS)
    private readonly timings: StatusReportTimings,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-status-report" });
  }

  public reported(sessionId: string, state: StatusReportState): void {
    this.forget(sessionId);
    if (this.stopped) {
      return;
    }
    this.atStart(sessionId, state);
    if (state === "working" || state === "blocked") {
      return;
    }
    const timer = setTimeout(
      () => {
        this.waiting.delete(sessionId);
        this.settle(sessionId, state);
      },
      state === "idle" ? this.timings.interruptedMs : this.timings.repliedMs,
    );
    timer.unref();
    this.waiting.set(sessionId, timer);
  }

  public forget(sessionId: string): void {
    const timer = this.waiting.get(sessionId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.waiting.delete(sessionId);
    }
  }

  public stop(): void {
    this.stopped = true;
    for (const timer of this.waiting.values()) {
      clearTimeout(timer);
    }
    this.waiting.clear();
  }

  private atStart(sessionId: string, state: StatusReportState): void {
    this.inTurn({ sessionId, state }, (queued) =>
      state === "blocked"
        ? this.blockedAtStart(queued)
        : this.status.wentOn(queued),
    );
  }

  private async blockedAtStart(queued: QueuedSession): Promise<void> {
    if (this.stopped) {
      return;
    }
    const before = await this.status.current(queued);
    const status = await this.status.blocked(queued);
    if (status === before) {
      return;
    }
    const { sessionId } = queued;
    this.record(queued, { state: "blocked", status });
    this.events.publish(
      new SessionInputNeededEvent(
        (await this.writer.found(sessionId)).taskId,
        sessionId,
        "permission",
        BLOCKED_START_REQUEST,
      ),
    );
  }

  private settle(sessionId: string, state: SettledStatusReport): void {
    this.inTurn({ sessionId, state }, (queued) => this.apply(queued, state));
  }

  private inTurn(
    { sessionId, state }: { sessionId: string; state: StatusReportState },
    run: (queued: QueuedSession) => Promise<unknown>,
  ): void {
    this.writer.run(sessionId, run).catch((error: unknown) => {
      this.logger.error("a status report could not be applied", {
        sessionId,
        state,
        err: error,
      });
    });
  }

  private async apply(
    queued: QueuedSession,
    state: SettledStatusReport,
  ): Promise<void> {
    if (this.stopped) {
      return;
    }
    const before = await this.status.current(queued);
    const status = await this.status.settled(queued, state);
    if (status === before) {
      return;
    }
    this.logger.info("a status report ended a reply no hook report ended", {
      sessionId: queued.sessionId,
      state,
      status,
    });
    this.record(queued, { state, status });
  }

  private record(
    queued: QueuedSession,
    { state, status }: { state: StatusReportState; status: SessionStatus },
  ): void {
    this.log.record({
      sessionId: queued.sessionId,
      conversationId: null,
      n: 0,
      event: STATUS_REPORT_EVENT,
      status,
      body: { state },
      bytes: null,
      at: this.clock.now(),
    });
  }
}
