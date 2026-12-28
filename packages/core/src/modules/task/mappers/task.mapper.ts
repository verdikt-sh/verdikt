import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import type { SessionView } from "@repo/core/modules/session/session.service";
import type { PickedUpTaskAggregate } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import type { TaskResponseDto } from "@repo/core/modules/task/mappers/task.response.dto";
import type { WorktreeView } from "@repo/core/modules/worktree/worktree.service";
import type { TaskTable } from "@repo/db/synced/tables/task.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

const instant = z.iso.datetime().transform((value) => new Date(value));

const REMOTE_TASK = z.object({
  id: z.string().min(1),
  owner: z.string().min(1),
  visibility: z.string().min(1),
  createdAt: instant,
  updatedAt: instant,
  deletedAt: instant.nullable(),
  title: z.string().min(1),
  repoName: z.string().min(1),
  repoRemote: z
    .string()
    .min(1)
    .nullish()
    .transform((remote) => remote ?? null),
  branch: z.string().min(1).nullable(),
  position: z.number(),
  state: z.string().min(1),
  pinned: z.boolean(),
  archivedAt: instant.nullable(),
  archivedDocuments: z.number().int().min(0).nullable(),
});

export interface RemoteTaskRow {
  orgId: string;
  row: Readonly<Record<string, unknown>>;
}

export interface TaskSurroundings {
  orgId: string | null;
  worktree: WorktreeView;
  sessions: readonly SessionView[];
}

export class TaskMapper implements PersistenceMapper<TaskAggregate, TaskTable> {
  public toDomain(row: Selectable<TaskTable>): TaskAggregate {
    return new TaskAggregate({
      id: row.id,
      props: {
        orgId: row.org_id,
        owner: row.owner,
        visibility: row.visibility,
        title: row.title,
        repoName: row.repo_name,
        repoRemote: row.repo_remote,
        branch: row.branch,
        position: row.position,
        deletedAt: row.deleted_at,
        state: row.state,
        pinned: row.pinned,
        archivedAt: row.archived_at,
        archivedDocuments: row.archived_documents,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public fromRemote({ orgId, row }: RemoteTaskRow): TaskAggregate | null {
    const parsed = REMOTE_TASK.safeParse(row);
    if (!parsed.success) {
      return null;
    }
    const { id, createdAt, updatedAt, ...props } = parsed.data;
    return new TaskAggregate({
      id,
      props: { ...props, orgId },
      createdAt,
      updatedAt,
    });
  }

  public toResponse(
    task: TaskAggregate,
    { orgId, worktree, sessions }: TaskSurroundings,
  ): TaskResponseDto {
    return {
      id: task.id,
      orgId,
      title: task.title,
      pinned: task.pinned,
      sessions: this.sessionsOf(sessions),
      repoName: task.repoName,
      branch: task.branch ?? worktree.branch,
      state: task.state,
      worktree: this.worktreeOf(worktree),
      pickedUp: null,
    };
  }

  public toPickedUpResponse(
    task: PickedUpTaskAggregate,
    { orgId, worktree, sessions }: TaskSurroundings,
  ): TaskResponseDto {
    return {
      id: task.taskId,
      orgId,
      title: task.title,
      pinned: false,
      sessions: this.sessionsOf(sessions),
      repoName: task.repoName,
      branch: worktree.branch,
      state: task.state,
      worktree: this.worktreeOf(worktree),
      pickedUp: {
        memberName: task.memberName,
        memberTaskState: task.memberTaskState,
      },
    };
  }

  public toPersistence(task: TaskAggregate): Insertable<TaskTable> {
    return {
      id: task.id,
      org_id: task.orgId,
      owner: task.owner,
      visibility: task.storedVisibility,
      created_at: task.createdAt,
      updated_at: task.updatedAt,
      deleted_at: task.deletedAt,
      title: task.title,
      repo_name: task.repoName,
      repo_remote: task.repoRemote,
      branch: task.branch,
      position: task.position,
      state: task.storedState,
      pinned: task.pinned,
      archived_at: task.archivedAt,
      archived_documents: task.archivedDocuments,
    };
  }

  private sessionsOf(
    sessions: readonly SessionView[],
  ): TaskResponseDto["sessions"] {
    return sessions.map((session) => ({
      id: session.id,
      title: session.title,
      status: session.status,
      markedUnread: session.markedUnread,
      state: session.state,
      lastActiveAt: session.lastActiveAt,
      conversationMissing: session.conversationMissing,
      agent: session.agent,
    }));
  }

  private worktreeOf(worktree: WorktreeView): TaskResponseDto["worktree"] {
    return {
      kind: worktree.kind,
      status: worktree.status,
      path: worktree.path,
      failure: worktree.failure,
    };
  }
}
