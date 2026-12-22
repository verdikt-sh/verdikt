import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunReadService } from "@repo/core/modules/flow/services/flow-run-read/flow-run-read.service";
import type { FlowRunView } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import type {
  NextStepInput,
  ReplyEndedNowInput,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";

@Injectable()
export class FlowStepHandoverService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly reads: FlowRunReadService,
    private readonly clock: ClockService,
    private readonly notice: FlowRunNoticeService,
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
    if (run.replyEnded({ seq: emittedFor, marker, at: this.clock.now() })) {
      await this.runs.save(run);
      if (run.isOver()) {
        this.notice.runChanged(run);
      } else {
        this.notice.changed(sessionId);
      }
    }
    return false;
  }
}
