export class FlowAskClosedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      seq: number;
      askId: string;
    },
  ) {}
}
