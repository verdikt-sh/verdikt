import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  FlowRef,
  FlowSnapshot,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export interface FlowRunProps {
  ref: FlowRef;
  snapshot: FlowSnapshot;
  stepIndex: number;
}

export interface StartFlowRunInput {
  sessionId: string;
  ref: FlowRef;
  snapshot: FlowSnapshot;
  at: Date;
}

export class FlowRunAggregate extends Entity<FlowRunProps> {
  public static start(input: StartFlowRunInput): FlowRunAggregate {
    return new FlowRunAggregate({
      id: input.sessionId,
      props: {
        ref: input.ref,
        snapshot: input.snapshot,
        stepIndex: 0,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get sessionId(): string {
    return this.id;
  }

  public get ref(): FlowRef {
    return this.props.ref;
  }

  public get snapshot(): FlowSnapshot {
    return this.props.snapshot;
  }

  public get stepIndex(): number {
    return this.props.stepIndex;
  }

  public currentStep(): SnapshotStep | null {
    return this.props.snapshot.steps[this.props.stepIndex] ?? null;
  }

  public isDone(): boolean {
    return this.props.stepIndex >= this.props.snapshot.steps.length - 1;
  }

  public advance(fromStep: number, at: Date): boolean {
    if (fromStep !== this.props.stepIndex || this.isDone()) {
      return false;
    }
    this.props.stepIndex += 1;
    this.touch(at);
    return true;
  }

  public catchUp(startedStep: number, at: Date): boolean {
    if (
      startedStep <= this.props.stepIndex ||
      startedStep >= this.props.snapshot.steps.length
    ) {
      return false;
    }
    this.props.stepIndex = startedStep;
    this.touch(at);
    return true;
  }

  public signalDone(step: number, at: Date): boolean {
    return (
      this.currentStep()?.transition === "goes-on" && this.advance(step, at)
    );
  }
}
