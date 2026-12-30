export class FlowStepHeldEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seq: number;
      flow: string;
      step: string;
      missing: readonly string[];
    },
  ) {}
}
