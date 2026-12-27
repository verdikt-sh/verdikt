import type { GivenValues } from "@repo/core/modules/flow/domain/flow/tool-step.types";
import type { VariantPlace } from "@repo/core/modules/flow/domain/flow/variant.types";
import type { ToolVersion } from "@repo/core/modules/tool/domain/tool/tool.types";

export class FlowToolStepStartedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      seq: number;
      round: number;
      attempt: number;
      taskId: string;
      flow: string;
      stepId: string;
      tool: ToolVersion;
      given: GivenValues;
      shown: GivenValues;
      declared: string[] | null;
      confirm: boolean;
      lane: boolean;
      variant: VariantPlace | null;
    },
  ) {}
}
