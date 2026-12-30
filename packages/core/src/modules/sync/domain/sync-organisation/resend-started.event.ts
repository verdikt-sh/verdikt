export class ResendStartedEvent {
  public constructor(
    public readonly orgId: string,
    public readonly resentAt: Date | null,
  ) {}
}
