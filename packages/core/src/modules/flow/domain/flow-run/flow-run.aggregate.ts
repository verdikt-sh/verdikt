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
  nextSessionId: string | null;
}

export interface StartFlowRunInput {
  sessionId: string;
  ref: FlowRef;
  snapshot: FlowSnapshot;
  at: Date;
}

export interface HandOverInput {
  sessionId: string;
  at: Date;
}

export class FlowRunAggregate extends Entity<FlowRunProps> {
  public static start(input: StartFlowRunInput): FlowRunAggregate {
    return FlowRunAggregate.atStep(input, 0);
  }

  private static atStep(
    { sessionId, ref, snapshot, at }: StartFlowRunInput,
    stepIndex: number,
  ): FlowRunAggregate {
    return new FlowRunAggregate({
      id: sessionId,
      props: { ref, snapshot, stepIndex, nextSessionId: null },
      createdAt: at,
      updatedAt: at,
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

  public get nextSessionId(): string | null {
    return this.props.nextSessionId;
  }

  public currentStep(): SnapshotStep | null {
    return this.props.snapshot.steps[this.props.stepIndex] ?? null;
  }

  public isDone(): boolean {
    return this.props.stepIndex >= this.props.snapshot.steps.length - 1;
  }

  public isHandedOver(): boolean {
    return this.props.nextSessionId !== null;
  }

  public advance(
    fromStep: number,
    next: HandOverInput,
  ): FlowRunAggregate | null {
    if (
      fromStep !== this.props.stepIndex ||
      this.isDone() ||
      this.isHandedOver()
    ) {
      return null;
    }
    this.props.nextSessionId = next.sessionId;
    this.touch(next.at);
    return FlowRunAggregate.atStep(
      {
        sessionId: next.sessionId,
        ref: this.props.ref,
        snapshot: this.props.snapshot,
        at: next.at,
      },
      this.props.stepIndex + 1,
    );
  }

  public signalDone(
    step: number,
    next: HandOverInput,
  ): FlowRunAggregate | null {
    return this.currentStep()?.transition === "goes-on"
      ? this.advance(step, next)
      : null;
  }

  public takeBack(nextSessionId: string, at: Date): boolean {
    if (this.props.nextSessionId !== nextSessionId) {
      return false;
    }
    this.props.nextSessionId = null;
    this.touch(at);
    return true;
  }
}
