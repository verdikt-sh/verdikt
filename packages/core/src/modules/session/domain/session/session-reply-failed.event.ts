export class SessionReplyFailedEvent {
  public constructor(
    public readonly taskId: string,
    public readonly sessionId: string,
    public readonly stepIndex: number | null,
    public readonly signInCommand: string | null,
  ) {}
}
