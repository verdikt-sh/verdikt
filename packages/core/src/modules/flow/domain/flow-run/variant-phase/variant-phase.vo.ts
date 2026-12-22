import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type {
  RunStatus,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ResolveTarget } from "@repo/core/modules/flow/domain/flow/merge.types";

export type VariantPhaseKind =
  | "starting"
  | "playing"
  | "setting-aside"
  | "keeping"
  | "merging"
  | "checking";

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
  merged: boolean;
  resolves: ResolveTarget["kind"] | null;
  items: number | null;
}

export interface VariantPhaseProps {
  steps: readonly SnapshotStep[];
  over: boolean;
  current: PhaseStep | null;
  parent: PhaseStep | null;
  children: number;
  lanesLive: number | null;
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
    if (this.stepOf(current.stepId)?.kind === "merge") {
      return !current.ended && current.status === "running" && !current.merged
        ? { kind: "merging", seq: current.seq }
        : null;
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
    if (current.resolves !== null) {
      return this.checkPhase(current, parent);
    }
    if (parent.ended || !this.isVariantStep(parent.stepId)) {
      return null;
    }
    const { lanesLive } = this.props;
    if (lanesLive !== null) {
      return {
        kind: lanesLive === 0 ? "setting-aside" : "playing",
        seq: parent.seq,
      };
    }
    return current.ended && !current.held && !current.kept
      ? { kind: "setting-aside", seq: current.seq }
      : { kind: "playing", seq: parent.seq };
  }

  private checkPhase(
    current: PhaseStep,
    parent: PhaseStep,
  ): VariantPhase | null {
    const answered = current.ended
      ? current.status === "canceled"
      : current.status === "waiting";
    return !parent.ended && current.resolves === "resolve" && answered
      ? { kind: "checking", seq: parent.seq }
      : null;
  }

  private isVariantStep(stepId: string): boolean {
    return this.props.variantStepIds.includes(stepId);
  }

  private stepOf(stepId: string): SnapshotStep | null {
    return this.props.steps.find(({ id }) => id === stepId) ?? null;
  }
}
