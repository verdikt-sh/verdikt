export class TaskActivitySavedEvent {
  public constructor(
    public readonly taskId: string,
    public readonly orgId: string,
  ) {}
}
