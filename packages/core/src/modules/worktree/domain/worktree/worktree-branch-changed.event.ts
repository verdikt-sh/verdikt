export class WorktreeBranchChangedEvent {
  public constructor(
    public readonly taskId: string,
    public readonly branch: string,
  ) {}
}
