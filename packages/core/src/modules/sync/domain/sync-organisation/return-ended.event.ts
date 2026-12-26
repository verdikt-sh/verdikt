export class ReturnEndedEvent {
  public constructor(
    public readonly taskId: string,
    public readonly orgId: string,
  ) {}
}
