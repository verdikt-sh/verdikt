export class FlowRunStoppedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
    },
  ) {}
}
