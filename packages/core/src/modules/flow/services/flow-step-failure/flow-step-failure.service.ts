import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowStepTurnOffService } from "@repo/core/modules/flow/services/flow-step-turn-off/flow-step-turn-off.service";
import { FlowSummaryWaitService } from "@repo/core/modules/flow/services/flow-summary-wait/flow-summary-wait.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionEndedEvent } from "@repo/core/modules/session/domain/session/session-ended.event";
import {
  type SessionExit,
  SessionService,
} from "@repo/core/modules/session/session.service";

export interface StepFailure {
  runId: string;
  seq: number;
  reason: string;
  err: unknown;
}

export interface SessionStepFailure extends Pick<
  StepFailure,
  "reason" | "err"
> {
  sessionId: string;
}

interface SessionStep {
  runId: string;
  seq: number;
}

type Fail = (run: FlowRunAggregate, at: Date) => boolean | Promise<boolean>;

function endingOf(exit: SessionExit | null): string {
  if (exit === null) {
    return "Its session was turned off before the step ended.";
  }
  const how =
    exit.signal === null
      ? `exit code ${String(exit.code ?? "unknown")}`
      : `signal ${exit.signal}`;
  return `Its session ended before the step did (${how}).`;
}

@EventsHandler(SessionEndedEvent)
@Injectable()
export class FlowStepFailureService implements IEventHandler<SessionEndedEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly notice: FlowRunNoticeService,
    private readonly queue: FlowRunQueueService,
    private readonly clock: ClockService,
    private readonly waits: FlowSummaryWaitService,
    private readonly turnOffs: FlowStepTurnOffService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async handle({ sessionId, exit }: SessionEndedEvent): Promise<void> {
    if ((await this.sessions.firstStartOf(sessionId)) !== "awaited") {
      await this.sessionEnded(sessionId, exit);
    }
  }

  public async sessionEnded(
    sessionId: string,
    exit: SessionExit | null,
  ): Promise<void> {
    let step: SessionStep | null = null;
    try {
      step = await this.stepIn(sessionId);
      if (step === null) {
        return;
      }
      const { runId, seq } = step;
      await this.queue.queued(runId, () => Promise.resolve());
      await this.waits.checksLast(sessionId);
      const reason = endingOf(exit);
      const ended = { early: false };
      const cut: { run: FlowRunAggregate | null } = { run: null };
      await this.applied(runId, async (run, at) => {
        if (
          exit === null &&
          this.worksIn(run, { seq, sessionId }) &&
          (await this.turnOffs.interrupts(run, seq))
        ) {
          cut.run = run;
          return true;
        }
        const exited = exit !== null && run.exited({ sessionId, exit, at });
        ended.early =
          this.worksIn(run, { seq, sessionId }) &&
          run.sessionEnded({ seq, reason, at });
        return exited || ended.early;
      });
      if (cut.run !== null) {
        await this.turnOffs.told(cut.run);
      }
      if (ended.early) {
        this.logger.warn("the session of a flow step ended before the step", {
          runId,
          seq,
          sessionId,
          exit,
        });
      }
    } catch (error) {
      this.logger.error("the end of a session could not fail its flow step", {
        runId: step?.runId ?? null,
        sessionId,
        err: error,
      });
    }
  }

  public failed(failure: StepFailure): Promise<void> {
    const { seq, reason } = failure;
    return this.kept(failure, (run, at) => run.stepFailed({ seq, reason, at }));
  }

  public async stopped(failure: StepFailure): Promise<void> {
    await this.failed(failure);
    const { runId, seq } = failure;
    try {
      await this.turnedOff(failure);
    } catch (error) {
      this.logger.error("the session of a failed flow step stays on", {
        runId,
        seq,
        err: error,
      });
    }
  }

  private async kept(
    { runId, seq, reason, err }: StepFailure,
    fail: Fail,
  ): Promise<void> {
    if (this.sessions.isQuitting()) {
      this.logger.warn("a flow step was cut as Verdikt quit", {
        runId,
        seq,
        reason,
        err,
      });
      return;
    }
    this.logger.error("a flow step could not go on", {
      runId,
      seq,
      reason,
      err,
    });
    try {
      await this.applied(runId, fail);
    } catch (error) {
      this.logger.error("a flow step that could not go on stays as it was", {
        runId,
        seq,
        err: error,
      });
    }
  }

  public async failedIn({
    sessionId,
    reason,
    err,
  }: SessionStepFailure): Promise<void> {
    const step = await this.stepIn(sessionId).catch((error: unknown) => {
      this.logger.error("the flow run of a session could not be read", {
        sessionId,
        err: error,
      });
      return null;
    });
    if (step === null) {
      this.logger.error("the session of a flow step is in no flow run", {
        sessionId,
        reason,
        err,
      });
      return;
    }
    const { runId, seq } = step;
    await this.kept(
      { runId, seq, reason, err },
      (run, at) =>
        this.worksIn(run, { seq, sessionId }) &&
        run.stepFailed({ seq, reason, at }),
    );
  }

  private async stepIn(sessionId: string): Promise<SessionStep | null> {
    const run = await this.runs.bySessionId(sessionId);
    const seq = run?.runs().stepOf(sessionId)?.seq ?? null;
    return run === null || seq === null ? null : { runId: run.id, seq };
  }

  private worksIn(
    run: FlowRunAggregate,
    { seq, sessionId }: { seq: number; sessionId: string },
  ): boolean {
    return run.runs().stepOf(sessionId)?.seq === seq;
  }

  private applied(runId: string, fail: Fail): Promise<boolean> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run === null || !(await fail(run, this.clock.now()))) {
        return false;
      }
      await this.runs.save(run);
      this.notice.runChanged(run);
      return true;
    });
  }

  private async turnedOff({ runId, seq, reason }: StepFailure): Promise<void> {
    const step = (await this.runs.getById(runId))?.stepAt(seq) ?? null;
    const isStopped =
      step?.isIn("failed") === true ||
      (step?.isHeld() === true && step.failure === reason);
    const sessionId = isStopped ? step.sessionId : null;
    if (sessionId !== null && this.sessions.isLive(sessionId)) {
      await this.sessions.turn(sessionId, "off");
    }
  }
}
