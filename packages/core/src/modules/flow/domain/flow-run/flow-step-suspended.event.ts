export class FlowStepSuspendedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seq: number;
      flow: string;
      waitsFor: "answer" | "approval";
      text: string;
      choices: string[];
    },
  ) {}
}
