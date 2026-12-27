import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepStatus } from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type { RunStatus } from "@repo/core/modules/flow/domain/flow/flow.types";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@Injectable()
export class FlowToolAskViewService {
  public constructor(private readonly tools: ToolService) {}

  public statusOf(run: FlowRunAggregate): RunStatus {
    return run.status === "running" && this.askedBy(run).length > 0
      ? "suspended"
      : run.status;
  }

  public statusesOf(run: FlowRunAggregate): StepStatus[] {
    const asked = new Set(this.askedBy(run).map(({ stepId }) => stepId));
    return run
      .path()
      .statuses()
      .map((status, index) =>
        status === "running" && asked.has(run.snapshot.steps[index]?.id ?? "")
          ? "suspended"
          : status,
      );
  }

  public isAskedAt(run: FlowRunAggregate, { seq }: StepRunEntity): boolean {
    return this.askedBy(run).some((step) => step.seq === seq);
  }

  private askedBy(run: FlowRunAggregate): StepRunEntity[] {
    return this.tools.flowQuestions().flatMap(({ caller }) => {
      const step = caller.runId === run.id ? run.stepAt(caller.stepSeq) : null;
      return step?.isIn("running") === true ? [step] : [];
    });
  }
}
