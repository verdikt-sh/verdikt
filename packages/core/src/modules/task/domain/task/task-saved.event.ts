export class TaskSavedEvent {
  public constructor(public readonly taskIds: readonly string[]) {}
}
