import type { LaneToMerge } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { MergeReport } from "@repo/core/modules/flow/domain/flow/merge.types";
import type { VariantStep } from "@repo/core/modules/flow/domain/flow/variant.types";

export class FlowMergeCheckEvent {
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
      report: MergeReport;
      lane: string;
      leaves: boolean;
    },
  ) {}
}
