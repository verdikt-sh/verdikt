export class FlowStepFailedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seq: number;
      flow: string;
      step: string;
      failure: string | null;
    },
  ) {}
}
