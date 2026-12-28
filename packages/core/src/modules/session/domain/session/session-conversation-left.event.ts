export class SessionConversationLeftEvent {
  public constructor(
    public readonly taskId: string,
    public readonly sessionId: string,
    public readonly conversationId: string,
    public readonly conversationFile: string,
  ) {}
}
