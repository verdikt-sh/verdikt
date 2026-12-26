export class TaskActivitySavedEvent {
  public constructor(
    public readonly taskIds: readonly string[],
    public readonly orgId: string,
  ) {}
}
