export class TaskActivityChangedEvent {
  public constructor(public readonly taskIds: readonly string[]) {}
}
