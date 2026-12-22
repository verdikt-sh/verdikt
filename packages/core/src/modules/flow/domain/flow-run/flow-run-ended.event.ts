export class FlowRunEndedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seq: number;
      flow: string;
      status: "success" | "failed";
      at: Date;
    },
  ) {}
}
