import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type { MergeReport } from "@repo/core/modules/flow/domain/flow/merge.types";

export interface MergeChoiceProps {
  parentSeq: number | null;
  sessionId: string | null;
  held: boolean;
  merge: MergeReport | null;
}

export class MergeChoiceVO extends ValueObject<MergeChoiceProps> {
  public static of(step: StepRunEntity): MergeChoiceVO {
    return new MergeChoiceVO({
      parentSeq: step.parentSeq,
      sessionId: step.sessionId,
      held: step.isHeld(),
      merge: step.merge,
    });
  }

  public isAwaited(): boolean {
    return this.props.held && this.props.merge?.failure === "choice";
  }

  public hasNoSession(): boolean {
    const { parentSeq, sessionId, merge } = this.props;
    const lane = merge?.checked[0] ?? null;
    return (
      parentSeq !== null &&
      sessionId === null &&
      lane?.outcome === "conflict" &&
      lane.hunks === 0 &&
      lane.unmarked.length > 0
    );
  }

  protected validate(): void {}
}
