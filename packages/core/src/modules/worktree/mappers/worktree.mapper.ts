import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import {
  isWorktreeBaseFetch,
  isWorktreeFailure,
  WorktreeAggregate,
  type WorktreeBase,
} from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import type { WorktreeTable } from "@repo/db/sqlite/tables/worktree.table";
import type { Insertable, Selectable } from "kysely";

function baseOf(row: Selectable<WorktreeTable>): WorktreeBase | null {
  const { base_ref: ref, base_commit: commit, base_fetch: fetch } = row;
  if (ref === null || commit === null) {
    return null;
  }
  return {
    ref,
    commit,
    remote: row.base_remote,
    fetch: fetch !== null && isWorktreeBaseFetch(fetch) ? fetch : null,
    fetchedAt: row.base_fetched_at,
  };
}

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
        failure:
          failure === null || isWorktreeFailure(failure) ? failure : "unknown",
        base: baseOf(row),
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
      failure: worktree.failure,
      base_ref: worktree.base?.ref ?? null,
      base_commit: worktree.base?.commit ?? null,
      base_remote: worktree.base?.remote ?? null,
      base_fetch: worktree.base?.fetch ?? null,
      base_fetched_at: worktree.base?.fetchedAt ?? null,
      created_at: worktree.createdAt,
      updated_at: worktree.updatedAt,
    };
  }
}
