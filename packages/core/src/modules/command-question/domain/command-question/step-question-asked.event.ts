export class StepQuestionAskedEvent {
  public constructor(
    public readonly props: {
      taskId: string;
      runId: string;
      seq: number;
      questionId: string;
      request: string;
    },
  ) {}
}
