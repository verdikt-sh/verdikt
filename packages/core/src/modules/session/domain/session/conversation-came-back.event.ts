export class ConversationCameBackEvent {
  public constructor(
    public readonly taskId: string,
    public readonly sessionId: string,
  ) {}
}
