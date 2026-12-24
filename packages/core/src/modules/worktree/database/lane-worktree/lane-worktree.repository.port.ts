import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { LaneWorktreeAggregate } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.aggregate";

export const LANE_WORKTREE_REPOSITORY = Symbol("LANE_WORKTREE_REPOSITORY");

export interface LaneWorktreeRepositoryPort extends RepositoryPort<LaneWorktreeAggregate> {
  ofTask(taskId: string): Promise<LaneWorktreeAggregate[]>;
  ofTasks(taskIds: readonly string[]): Promise<LaneWorktreeAggregate[]>;
}
