import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { GoneOn } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import type { StepRunInput } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";

export interface RestartRunInput {
  runId: string;
  index: number;
  args: string | null;
}

type Move = (run: FlowRunAggregate, at: Date) => GoneOn | null;

@Injectable()
export class FlowRunControlService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly notice: FlowRunNoticeService,
    private readonly queue: FlowRunQueueService,
    private readonly clock: ClockService,
  ) {}

  public skip({ runId, seq }: StepRunInput): Promise<StepTarget | null> {
    return this.moved(runId, (run, at) =>
      run.skip({ seq, nextSessionId: randomUUID(), at }),
    );
  }

  public restart({
    runId,
    index,
    args,
  }: RestartRunInput): Promise<StepTarget | null> {
    return this.moved(runId, (run, at) =>
      run.restart({ index, args, nextSessionId: randomUUID(), at }),
    );
  }

  public resume(runId: string): Promise<StepTarget | null> {
    return this.moved(runId, (run, at) =>
      run.resume({ nextSessionId: randomUUID(), at }),
    );
  }

  public pause(runId: string): Promise<boolean> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run?.pause(this.clock.now()) !== true) {
        return false;
      }
      await this.runs.save(run);
      this.notice.runChanged(run);
      return true;
    });
  }

  public stop(runId: string): Promise<boolean> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run?.cancel(this.clock.now()) !== true) {
        return false;
      }
      await this.runs.save(run);
      this.notice.stopped(run);
      this.notice.runChanged(run);
      return true;
    });
  }

  private moved(runId: string, move: Move): Promise<StepTarget | null> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run === null) {
        return null;
      }
      const from = run.runs().sessionIds().at(-1) ?? null;
      const asked = run.currentStep();
      const askedSeq = asked?.isIn("suspended") === true ? asked.seq : null;
      const at = this.clock.now();
      const gone = move(run, at);
      if (gone === null) {
        return null;
      }
      await this.runs.save(run);
      if (
        askedSeq !== null &&
        run.stepAt(askedSeq)?.isIn("suspended") !== true
      ) {
        this.notice.askClosed(run, askedSeq);
      }
      if (gone.kind === "next") {
        await this.scriptSteps.opened(run, { from, next: gone.step, at });
      }
      this.notice.runChanged(run);
      const current = run.currentStep();
      return current === null ? null : run.runs().targetAt(current.seq);
    });
  }
}
