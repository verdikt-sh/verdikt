export class StepQuestionClosedEvent {
  public constructor(public readonly props: { runId: string; seq: number }) {}
}
