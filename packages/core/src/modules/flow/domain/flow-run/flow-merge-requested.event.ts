import type { LaneToMerge } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { VariantStep } from "@repo/core/modules/flow/domain/flow/variant.types";

export type {
  LaneConflict,
  LaneMergeOutcome,
  MergedSide,
  MergeReport,
  UnmarkedConflict,
} from "@repo/core/modules/flow/domain/flow/merge.types";

export class FlowMergeRequestedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seq: number;
      variantStep: VariantStep;
      start: string | null;
      lanes: LaneToMerge[];
      laneSeqs: number[];
      attempt: string | null;
    },
  ) {}
}
