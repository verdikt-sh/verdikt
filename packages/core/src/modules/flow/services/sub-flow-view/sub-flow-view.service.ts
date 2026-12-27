import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import type { RunLanes } from "@repo/core/modules/flow/services/flow-run-lane-view/flow-run-lane-view.service";
import { FlowRunRowService } from "@repo/core/modules/flow/services/flow-run-row/flow-run-row.service";
import type {
  RunParentView,
  SubFlowView,
} from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import { FlowToolAskViewService } from "@repo/core/modules/flow/services/flow-tool-ask/flow-tool-ask-view.service";

export interface SubOfInput {
  run: FlowRunAggregate;
  step: StepRunEntity;
  children: readonly FlowRunAggregate[];
  lanes: RunLanes;
}

export interface ParentOfInput {
  run: FlowRunAggregate;
  parent: FlowRunAggregate | null;
}

@Injectable()
export class SubFlowViewService {
  public constructor(
    private readonly rows: FlowRunRowService,
    private readonly subFlows: SubFlowDomainService,
    private readonly toolAsks: FlowToolAskViewService,
  ) {}

  public subOf({ run, step, children, lanes }: SubOfInput): SubFlowView | null {
    const child = this.subFlows.childOf({ runId: run.id, step }, children);
    if (child === null) {
      return null;
    }
    const current = child.currentStep();
    return {
      runId: child.id,
      flowName: child.snapshot.name,
      status: this.toolAsks.statusOf(child),
      stop: child.path().stop(),
      paused: child.isPaused(),
      stepIndex: current === null ? 0 : child.path().placeOf(current.seq),
      stepCount: child.snapshot.steps.length,
      steps: child.steps.flatMap(
        (played) => this.rows.rowOf({ run: child, lanes }, played) ?? [],
      ),
    };
  }

  public parentOf({ run, parent }: ParentOfInput): RunParentView | null {
    const seq = run.parent()?.seq ?? null;
    const step = seq === null ? null : (parent?.stepAt(seq) ?? null);
    if (parent === null || step === null) {
      return null;
    }
    return {
      runId: parent.id,
      seq: step.seq,
      flowName: parent.snapshot.name,
      stepId: step.stepId,
      stepIndex: parent.path().placeOf(step.seq),
      stepCount: parent.snapshot.steps.length,
    };
  }
}
