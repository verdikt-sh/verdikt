export class FlowLanesClosingEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seqs: readonly number[];
    },
  ) {}
}
