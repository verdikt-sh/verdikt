import type { OutputsByStep } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type {
  FrozenScript,
  InputValue,
  ItemValue,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { VariantPlace } from "@repo/core/modules/flow/domain/flow/variant.types";

export class FlowScriptStepStartedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      seq: number;
      round: number;
      attempt: number;
      taskId: string;
      flow: string;
      script: FrozenScript;
      timeoutMs: number;
      argument: string;
      inputs: InputValue[];
      declared: string[] | null;
      secrets: string[];
      steps: OutputsByStep;
      item: ItemValue | null;
      runKey: string | null;
      stepId: string;
      variant: VariantPlace | null;
      lane: boolean;
    },
  ) {}
}
