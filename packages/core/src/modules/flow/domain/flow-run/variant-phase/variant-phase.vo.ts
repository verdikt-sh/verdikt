import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type {
  RunStatus,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export type VariantPhaseKind =
  | "starting"
  | "playing"
  | "setting-aside"
  | "keeping";

export interface VariantPhase {
  kind: VariantPhaseKind;
  seq: number;
}

export interface PhaseStep {
  seq: number;
  stepId: string;
  status: RunStatus;
  ended: boolean;
  held: boolean;
  kept: boolean;
  answered: boolean;
  items: number | null;
}

export interface VariantPhaseProps {
  steps: readonly SnapshotStep[];
  over: boolean;
  current: PhaseStep | null;
  parent: PhaseStep | null;
  children: number;
  variantStepIds: readonly string[];
}

export class VariantPhaseVO extends ValueObject<VariantPhaseProps> {
  public phase(): VariantPhase | null {
    const { over, current, parent } = this.props;
    if (over || current === null) {
      return null;
    }
    if (parent !== null) {
      return this.itemPhase(current, parent);
    }
    if (this.isVariantStep(current.stepId)) {
      return !current.ended &&
        this.props.children === 0 &&
        (current.items ?? 0) > 0
        ? { kind: "starting", seq: current.seq }
        : null;
    }
    return current.answered &&
      !current.ended &&
      current.status === "running" &&
      this.keepsVariant(current.stepId)
      ? { kind: "keeping", seq: current.seq }
      : null;
  }

  public keepsVariant(stepId: string): boolean {
    const step = this.stepOf(stepId);
    return step?.kind === "choose" && this.isVariantStep(step.variants);
  }

  protected validate(): void {}

  private itemPhase(
    current: PhaseStep,
    parent: PhaseStep,
  ): VariantPhase | null {
    if (parent.ended || !this.isVariantStep(parent.stepId)) {
      return null;
    }
    return current.ended && !current.held && !current.kept
      ? { kind: "setting-aside", seq: current.seq }
      : { kind: "playing", seq: parent.seq };
  }

  private isVariantStep(stepId: string): boolean {
    return this.props.variantStepIds.includes(stepId);
  }

  private stepOf(stepId: string): SnapshotStep | null {
    return this.props.steps.find(({ id }) => id === stepId) ?? null;
  }
}
