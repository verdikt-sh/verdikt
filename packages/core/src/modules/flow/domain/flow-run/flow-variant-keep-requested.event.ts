import type {
  VariantStep,
  VariantPlace,
} from "@repo/core/modules/flow/domain/flow/variant.types";

export class FlowVariantKeepRequestedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seq: number;
      variantStep: VariantStep;
      start: string | null;
      winner: VariantPlace | null;
      keptResult: boolean;
      losers: VariantPlace[];
      laneSeqs: number[];
    },
  ) {}
}
