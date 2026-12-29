export type InterruptionCause = "quit" | "turned-off";

export class FlowRunInterruptedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seq: number;
      flow: string;
      step: string;
      cause: InterruptionCause;
    },
  ) {}
}
