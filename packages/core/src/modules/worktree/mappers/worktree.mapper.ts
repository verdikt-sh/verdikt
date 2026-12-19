import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import {
  isWorktreeFailure,
  WorktreeAggregate,
} from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import type { WorktreeTable } from "@repo/db/sqlite/tables/worktree.table";
import type { Insertable, Selectable } from "kysely";

export class WorktreeMapper implements PersistenceMapper<
  WorktreeAggregate,
  WorktreeTable
> {
  public toDomain(row: Selectable<WorktreeTable>): WorktreeAggregate {
    const failure = row.failure;
    return new WorktreeAggregate({
      id: row.task_id,
      props: {
        repoId: row.repo_id,
        path: row.path,
        branch: row.branch,
        status: row.status,
        kind: row.kind,
        failure:
          failure === null || isWorktreeFailure(failure) ? failure : "unknown",
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(worktree: WorktreeAggregate): Insertable<WorktreeTable> {
    return {
      task_id: worktree.taskId,
      repo_id: worktree.repoId,
      path: worktree.path,
      branch: worktree.branch,
      status: worktree.status,
      kind: worktree.kind,
      failure: worktree.failure,
      created_at: worktree.createdAt,
      updated_at: worktree.updatedAt,
    };
  }
}
