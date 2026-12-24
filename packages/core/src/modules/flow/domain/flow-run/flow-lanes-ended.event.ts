import type { LaneToSetAside } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { VariantStep } from "@repo/core/modules/flow/domain/flow/variant.types";

export class FlowLanesEndedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seq: number;
      variantStep: VariantStep;
      start: string | null;
      lanes: LaneToSetAside[];
    },
  ) {}
}
