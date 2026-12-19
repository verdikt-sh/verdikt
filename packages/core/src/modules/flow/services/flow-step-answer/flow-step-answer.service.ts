import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import type { StepRunInput } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";

export interface AnswerStepInput extends StepRunInput {
  answer: string;
  fields: Readonly<Record<string, string>>;
}

@Injectable()
export class FlowStepAnswerService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly notice: FlowRunNoticeService,
    private readonly queue: FlowRunQueueService,
    private readonly clock: ClockService,
  ) {}

  public answered({
    runId,
    seq,
    answer,
    fields,
  }: AnswerStepInput): Promise<boolean> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run === null) {
        return false;
      }
      const at = this.clock.now();
      const from = run.runs().sessionIds().at(-1) ?? null;
      const end = run.answered({
        seq,
        answer,
        fields,
        nextSessionId: randomUUID(),
        at,
      });
      if (end.kind === "ignored") {
        return false;
      }
      await this.runs.save(run);
      if (end.kind === "next") {
        await this.scriptSteps.opened(run, { from, next: end.step, at });
      }
      this.notice.runChanged(run);
      return true;
    });
  }

  public approved({ runId, seq }: StepRunInput): Promise<StepTarget | null> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run === null) {
        return null;
      }
      const from = run.runs().sessionIds().at(-1) ?? null;
      const approved = run.approved({
        seq,
        sessionId: this.scriptSteps.sessionFor(run, seq),
        at: this.clock.now(),
      });
      const step = run.stepAt(seq);
      if (!approved || step === null) {
        return null;
      }
      await this.runs.save(run);
      await this.scriptSteps.resumed(run, { from, next: step });
      this.notice.runChanged(run);
      return run.runs().targetAt(seq);
    });
  }

  public rejected({ runId, seq }: StepRunInput): Promise<boolean> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run?.rejected({ seq, at: this.clock.now() }) !== true) {
        return false;
      }
      await this.runs.save(run);
      this.notice.runChanged(run);
      return true;
    });
  }
}
