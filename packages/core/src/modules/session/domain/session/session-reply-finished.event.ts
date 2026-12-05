export class SessionReplyFinishedEvent {
  public constructor(
    public readonly taskId: string,
    public readonly sessionId: string,
    public readonly lastMessage: string | null,
  ) {}
}
