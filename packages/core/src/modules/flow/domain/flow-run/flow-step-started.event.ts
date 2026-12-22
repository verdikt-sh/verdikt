import type { FlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";

export class FlowStepStartedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seq: number;
      flow: string;
      level: FlowLevel;
      step: number;
      steps: number;
      at: Date;
    },
  ) {}
}
