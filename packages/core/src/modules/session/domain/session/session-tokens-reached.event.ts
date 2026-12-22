export class SessionTokensReachedEvent {
  public constructor(
    public readonly props: { sessionId: string; taskId: string },
  ) {}
}
