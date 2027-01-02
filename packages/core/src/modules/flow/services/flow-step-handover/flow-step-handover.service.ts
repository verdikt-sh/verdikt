import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowRunReadService } from "@repo/core/modules/flow/services/flow-run-read/flow-run-read.service";
import type { FlowRunView } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import type {
  NextStepInput,
  ReplyEndedNowInput,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import { FlowStepFailureService } from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import {
  FlowSummaryWaitService,
  type SummaryCheckTurn,
} from "@repo/core/modules/flow/services/flow-summary-wait/flow-summary-wait.service";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";
import {
  FlowWorkflowStepService,
  type WorkflowReplyEnd,
} from "@repo/core/modules/flow/services/flow-workflow-step/flow-workflow-step.service";

const SUMMARY_NOT_READ = "The end of its workflow could not be read.";

interface SummaryCheck extends SummaryCheckTurn {
  runId: string;
  seq: number;
  sessionId: string;
}

@Injectable()
export class FlowStepHandoverService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly reads: FlowRunReadService,
    private readonly clock: ClockService,
    private readonly notice: FlowRunNoticeService,
    private readonly workflowSteps: FlowWorkflowStepService,
    private readonly waits: FlowSummaryWaitService,
    private readonly queue: FlowRunQueueService,
    private readonly failures: FlowStepFailureService,
    private readonly turns: FlowTaskTurnService,
  ) {}

  public async next({
    sessionId,
    fromStep,
  }: NextStepInput): Promise<FlowRunView> {
    const run = await this.runs.bySessionId(sessionId);
    if (run === null) {
      throw new ArgumentInvalidException("this session runs no flow", {
        metadata: { sessionId },
      });
    }
    if (run.runs().stepOf(sessionId)?.seq === fromStep) {
      await this.turns.turnedOnFor(run);
      await this.scriptSteps.handedOver({
        run,
        from: sessionId,
        seq: fromStep,
      });
    }
    return this.reads.viewOf(run, run.runs().stepOf(sessionId)?.seq ?? 0);
  }

  public async replyEnded({
    sessionId,
    emittedFor,
    marker,
  }: ReplyEndedNowInput): Promise<boolean> {
    const run = await this.runs.bySessionId(sessionId);
    if (run?.runs().stepOf(sessionId)?.seq !== emittedFor) {
      return false;
    }
    if (run.path().snapshotStep(emittedFor)?.kind === "workflow") {
      this.waits.over(sessionId);
      return this.workflowReplyEnded({
        run,
        seq: emittedFor,
        sessionId,
        marker,
        waited: false,
      });
    }
    const goesOn =
      run.path().snapshotStep(emittedFor)?.transition === "goes-on";
    if (
      marker &&
      goesOn &&
      (await this.scriptSteps.handedOver({
        run,
        from: sessionId,
        seq: emittedFor,
      }))
    ) {
      return true;
    }
    await this.settled(run, { seq: emittedFor, sessionId, marker });
    return false;
  }

  public async workStarted(sessionId: string, seq: number): Promise<boolean> {
    this.waits.over(sessionId);
    const run = await this.runs.bySessionId(sessionId);
    if (
      run?.runs().stepOf(sessionId)?.seq !== seq ||
      !run.workStarted({ seq, at: this.clock.now() })
    ) {
      return false;
    }
    await this.runs.save(run);
    this.notice.changed(run, sessionId);
    this.notice.variantRequested(run);
    return true;
  }

  private async workflowReplyEnded(reply: WorkflowReplyEnd): Promise<boolean> {
    const { run, seq, sessionId } = reply;
    const outcome = await this.workflowSteps.ended(reply);
    if (outcome.kind === "running") {
      await this.settled(run, { seq, sessionId, marker: false });
      return false;
    }
    if (outcome.kind === "late") {
      this.waits.checksLater(sessionId, (turn) =>
        this.summaryChecked({ runId: run.id, seq, sessionId, ...turn }),
      );
      return true;
    }
    this.waits.over(sessionId);
    await this.scriptSteps.ended({
      ...outcome.end,
      stopped: reply.waited && outcome.end.status !== "success",
    });
    return true;
  }

  private async summaryChecked({
    runId,
    seq,
    sessionId,
    token,
    waited,
  }: SummaryCheck): Promise<void> {
    try {
      await this.queue.queued(runId, async () => {
        if (!this.waits.isCurrent(sessionId, token)) {
          return;
        }
        const run = await this.runs.bySessionId(sessionId);
        const step = run?.runs().stepOf(sessionId) ?? null;
        if (run === null || step?.seq !== seq || step.endedAt !== null) {
          this.waits.over(sessionId);
          return;
        }
        await this.workflowReplyEnded({
          run,
          seq,
          sessionId,
          marker: true,
          waited,
        });
      });
    } catch (error) {
      this.waits.over(sessionId);
      await this.failures.failed({
        runId,
        seq,
        reason: SUMMARY_NOT_READ,
        err: error,
      });
    }
  }

  private async settled(
    run: FlowRunAggregate,
    {
      seq,
      sessionId,
      marker,
    }: { seq: number; sessionId: string; marker: boolean },
  ): Promise<void> {
    if (!run.replyEnded({ seq, marker, at: this.clock.now() })) {
      return;
    }
    await this.runs.save(run);
    if (run.isOver()) {
      this.notice.runChanged(run);
    } else {
      this.notice.changed(run, sessionId);
      this.notice.variantRequested(run);
    }
  }
}
