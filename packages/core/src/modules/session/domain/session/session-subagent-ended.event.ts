export class SessionSubagentEndedEvent {
  public constructor(
    public readonly taskId: string,
    public readonly sessionId: string,
  ) {}
}
