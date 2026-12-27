import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowToolStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-tool-step-started.event";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type { SnapshotToolStep } from "@repo/core/modules/flow/domain/flow/tool-step.types";
import { ToolStepDomainService } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import type { FlowRunToolStepView } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";

interface ToolStepViewInput {
  step: SnapshotToolStep;
  played: StepRunEntity | null;
  shown: Pick<FlowRunToolStepView, "status" | "round" | "outputs">;
}

@Injectable()
export class FlowToolStepService {
  public constructor(
    private readonly events: EventBus,
    private readonly toolSteps: ToolStepDomainService,
  ) {}

  public started(run: FlowRunAggregate, seq: number): void {
    const step = run.path().snapshotStep(seq);
    if (step?.kind !== "tool") {
      return;
    }
    this.events.publish(
      new FlowToolStepStartedEvent({
        runId: run.id,
        seq,
        round: run.path().playAt(seq).round,
        attempt: run.stepAt(seq)?.attempt ?? 0,
        taskId: run.taskId,
        flow: run.snapshot.name,
        stepId: step.id,
        tool: step.tool,
        given: this.toolSteps.valuesOf(step, this.placeOf(run, seq)),
        shown: this.toolSteps.shownOf(step, this.placeOf(run, seq)),
        declared: step.outputs?.map(({ key }) => key) ?? null,
        confirm: step.confirm,
        lane: run.isLaneAt(seq),
        variant: run.variantOf(seq),
      }),
    );
  }

  public viewOf(
    run: FlowRunAggregate,
    { step, played, shown }: ToolStepViewInput,
  ): FlowRunToolStepView {
    return {
      kind: "tool",
      id: step.id,
      tool: step.tool.name,
      ...this.toolSteps.writtenOf(
        played === null
          ? step.given
          : this.toolSteps.shownOf(step, this.placeOf(run, played.seq)),
      ),
      confirm: step.confirm,
      transition: step.transition,
      ...shown,
    };
  }

  private placeOf(run: FlowRunAggregate, seq: number) {
    return {
      snapshot: run.snapshot,
      at: {
        round: run.path().playAt(seq).round,
        outputs: run.runs().outputsBefore(seq),
        item: run.stepAt(seq)?.item?.value ?? null,
        variants: run.variantsBefore(seq),
      },
    };
  }
}
