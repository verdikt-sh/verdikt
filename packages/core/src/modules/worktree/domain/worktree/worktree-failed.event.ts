import type { WorktreeFailure } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";

export class WorktreeFailedEvent {
  public constructor(
    public readonly taskId: string,
    public readonly failure: WorktreeFailure,
  ) {}
}
