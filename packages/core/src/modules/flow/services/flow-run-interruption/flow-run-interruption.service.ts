import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import {
  FlowRunInterruptedEvent,
  type InterruptionCause,
} from "@repo/core/modules/flow/domain/flow-run/flow-run-interrupted.event";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowStepContinuedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-continued.event";

@Injectable()
export class FlowRunInterruptionService {
  public constructor(private readonly events: EventBus) {}

  public interrupted(run: FlowRunAggregate, cause: InterruptionCause): void {
    const seq =
      run
        .liveSeqs()
        .find((live) => run.stepAt(live)?.isIn("interrupted") === true) ?? null;
    const step = seq === null ? null : run.path().snapshotStep(seq);
    if (seq === null || step === null) {
      return;
    }
    this.events.publish(
      new FlowRunInterruptedEvent({
        runId: run.id,
        taskId: run.taskId,
        seq,
        flow: run.snapshot.name,
        step: step.id,
        cause,
      }),
    );
  }

  public continued(run: FlowRunAggregate, seq: number): void {
    this.events.publish(
      new FlowStepContinuedEvent({ runId: run.id, taskId: run.taskId, seq }),
    );
  }
}
