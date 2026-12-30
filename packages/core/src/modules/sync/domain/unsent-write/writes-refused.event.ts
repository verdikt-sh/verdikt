export class WritesRefusedEvent {
  public constructor(
    public readonly orgId: string,
    public readonly count: number,
  ) {}
}
