export class FlowStepContinuedEvent {
  public constructor(
    public readonly props: { runId: string; taskId: string; seq: number },
  ) {}
}
