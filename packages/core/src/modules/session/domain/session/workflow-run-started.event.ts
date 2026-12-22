export class WorkflowRunStartedEvent {
  public constructor(
    public readonly sessionId: string,
    public readonly runId: string,
  ) {}
}
