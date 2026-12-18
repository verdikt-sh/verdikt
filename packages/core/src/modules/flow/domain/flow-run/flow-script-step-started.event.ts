import type { OutputsByStep } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { FrozenScript } from "@repo/core/modules/flow/domain/flow/flow.types";

export class FlowScriptStepStartedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      seq: number;
      round: number;
      taskId: string;
      script: FrozenScript;
      timeoutMs: number;
      argument: string;
      steps: OutputsByStep;
    },
  ) {}
}
