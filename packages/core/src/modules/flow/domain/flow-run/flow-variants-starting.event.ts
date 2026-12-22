import type {
  VariantStep,
  VariantPlace,
} from "@repo/core/modules/flow/domain/flow/variant.types";

export class FlowVariantsStartingEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seq: number;
      variantStep: VariantStep;
      places: VariantPlace[];
    },
  ) {}
}
