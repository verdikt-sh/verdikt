import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunReadService } from "@repo/core/modules/flow/services/flow-run-read/flow-run-read.service";
import type { FlowRunView } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import type {
  NextStepInput,
  ReplyEndedNowInput,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import { FlowWorkflowStepService } from "@repo/core/modules/flow/services/flow-workflow-step/flow-workflow-step.service";

@Injectable()
export class FlowStepHandoverService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly reads: FlowRunReadService,
    private readonly clock: ClockService,
    private readonly notice: FlowRunNoticeService,
    private readonly workflowSteps: FlowWorkflowStepService,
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
      const end = await this.workflowSteps.ended({
        run,
        seq: emittedFor,
        sessionId,
        marker,
      });
      if (end === null) {
        await this.settled(run, { seq: emittedFor, sessionId, marker: false });
        return false;
      }
      await this.scriptSteps.ended(end);
      return true;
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
    const run = await this.runs.bySessionId(sessionId);
    if (
      run?.runs().stepOf(sessionId)?.seq !== seq ||
      !run.workStarted({ seq, at: this.clock.now() })
    ) {
      return false;
    }
    await this.runs.save(run);
    this.notice.changed(sessionId);
    return true;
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
      this.notice.changed(sessionId);
    }
  }
}
