export class LaneWorktreeReadyEvent {
  public constructor(
    public readonly laneId: string,
    public readonly taskId: string,
    public readonly runId: string,
    public readonly seq: number,
    public readonly path: string,
  ) {}
}
