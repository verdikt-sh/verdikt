export class LaneWorktreeRemovedEvent {
  public constructor(
    public readonly laneId: string,
    public readonly taskId: string,
    public readonly runId: string,
  ) {}
}
