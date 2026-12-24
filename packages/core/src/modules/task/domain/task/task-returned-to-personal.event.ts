export class TaskReturnedToPersonalEvent {
  public constructor(
    public readonly taskId: string,
    public readonly orgId: string,
  ) {}
}
