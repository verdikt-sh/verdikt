export class FlowDeletedEvent {
  public constructor(
    public readonly flowId: string,
    public readonly writtenByTaskIds: readonly string[],
  ) {}
}
