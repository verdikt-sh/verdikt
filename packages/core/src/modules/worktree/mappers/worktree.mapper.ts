import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import {
  isWorktreeFailure,
  WorktreeAggregate,
} from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import type { WorktreeTable } from "@repo/db/sqlite/tables/worktree.table";
import type { Insertable, Selectable } from "kysely";

function checkoutMark(taskId: string): string {
  return `#${taskId}`;
}

function storedPathOf({ kind, path, taskId }: WorktreeAggregate): string {
  return kind === "checkout" ? `${path}${checkoutMark(taskId)}` : path;
}

function folderOf({
  kind,
  path,
  task_id: taskId,
}: Pick<Selectable<WorktreeTable>, "kind" | "path" | "task_id">): string {
  const mark = checkoutMark(taskId);
  return kind === "checkout" && path.endsWith(mark)
    ? path.slice(0, -mark.length)
    : path;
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
        path: folderOf(row),
        branch: row.branch,
        detachedCommit: row.detached_commit,
        status: row.status,
        kind: row.kind,
        failure:
          failure === null || isWorktreeFailure(failure) ? failure : "unknown",
        startRef: row.start_ref,
        launchNote: row.launch_note,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(worktree: WorktreeAggregate): Insertable<WorktreeTable> {
    return {
      task_id: worktree.taskId,
      repo_id: worktree.repoId,
      path: storedPathOf(worktree),
      branch: worktree.branch,
      detached_commit: worktree.detachedCommit,
      status: worktree.status,
      kind: worktree.kind,
      failure: worktree.failure,
      start_ref: worktree.startRef,
      launch_note: worktree.launchNote,
      created_at: worktree.createdAt,
      updated_at: worktree.updatedAt,
    };
  }
}
