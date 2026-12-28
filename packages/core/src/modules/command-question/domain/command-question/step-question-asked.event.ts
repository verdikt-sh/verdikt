export class StepQuestionAskedEvent {
  public constructor(
    public readonly props: {
      taskId: string;
      runId: string;
      seq: number;
      request: string;
    },
  ) {}
}
