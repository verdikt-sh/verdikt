export class SessionStepStartedEvent {
  public constructor(
    public readonly props: {
      taskId: string;
      sessionId: string;
      conversationId: string | null;
      stepIndex: number;
      model: string;
      effort: string;
      at: Date;
    },
  ) {}
}
