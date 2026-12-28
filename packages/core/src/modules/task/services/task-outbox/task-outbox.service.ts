import { Inject, Injectable } from "@nestjs/common";
import type {
  SyncOutbox,
  SyncOutboxPageInput,
  SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";
import type {
  TaskOutboxEntry,
  TaskSent,
  TaskSaveArgs,
  TaskUploadPageInput,
  TaskUploadScope,
} from "@repo/core/modules/task/services/task-outbox/task-outbox.types";
import type { TaskTable } from "@repo/db/synced/tables/task.table";
import { type Selectable, sql } from "kysely";

const TASK_FIELDS = [
  "task.id",
  "task.visibility",
  "task.created_at",
  "task.updated_at",
  "task.deleted_at",
  "task.title",
  "task.repo_name",
  "task.repo_remote",
  "task.branch",
  "task.position",
  "task.state",
  "task.pinned",
  "task.archived_at",
  "task.archived_documents",
] as const;

type TaskFields = Omit<Selectable<TaskTable>, "org_id" | "owner">;

function argsOf(row: TaskFields): TaskSaveArgs {
  return {
    id: row.id,
    visibility: row.visibility,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    deletedAt: row.deleted_at?.toISOString() ?? null,
    title: row.title,
    repoName: row.repo_name,
    repoRemote: row.repo_remote,
    branch: row.branch,
    position: row.position,
    state: row.state,
    pinned: row.pinned,
    archivedAt: row.archived_at?.toISOString() ?? null,
    archivedDocuments: row.archived_documents,
  };
}

@Injectable()
export class TaskOutboxService implements SyncOutbox<TaskSaveArgs> {
  public readonly name = "task.save";

  public readonly pageMax = null;

  public constructor(@Inject(TASK_DB) private readonly db: TaskDb) {}

  public async open(orgId: string): Promise<void> {
    await this.db
      .insertInto("task_outbox_target")
      .values({ org_id: orgId })
      .onConflict((conflict) => conflict.column("org_id").doNothing())
      .execute();
  }

  public async close(orgId: string): Promise<void> {
    await this.db
      .deleteFrom("task_outbox_target")
      .where("org_id", "=", orgId)
      .execute();
  }

  public async waiting({ orgId, owner }: SyncWriter): Promise<number> {
    const row = await this.db
      .selectFrom("task_outbox")
      .innerJoin("task", "task.id", "task_outbox.task_id")
      .select((eb) => eb.fn.countAll<number | string>().as("waiting"))
      .where("task_outbox.org_id", "=", orgId)
      .where("task.owner", "=", owner)
      .executeTakeFirstOrThrow();
    return Number(row.waiting);
  }

  public async waitsForServer(taskId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom("task_outbox")
      .select("task_id")
      .where("task_id", "=", taskId)
      .executeTakeFirst();
    return row !== undefined;
  }

  public async waitingIn(orgId: string): Promise<string[]> {
    const rows = await this.db
      .selectFrom("task_outbox")
      .select("task_id")
      .where("org_id", "=", orgId)
      .execute();
    return rows.map(({ task_id: taskId }) => taskId);
  }

  public async uploadPage({
    after,
    limit,
    ...scope
  }: TaskUploadPageInput): Promise<TaskSaveArgs[]> {
    const rows = await this.inScope(scope)
      .select(TASK_FIELDS)
      .$if(after !== null, (query) =>
        query.where((where) =>
          where.or([
            where("task.updated_at", ">", after?.updatedAt ?? new Date(0)),
            where.and([
              where("task.updated_at", "=", after?.updatedAt ?? new Date(0)),
              where("task.id", ">", after?.id ?? ""),
            ]),
          ]),
        ),
      )
      .orderBy("task.updated_at")
      .orderBy("task.id")
      .limit(limit)
      .execute();
    return rows.map(argsOf);
  }

  public async rowsOfTasks(
    { orgId, owner }: SyncWriter,
    taskIds: readonly string[],
  ): Promise<TaskSaveArgs[]> {
    const rows = await this.db
      .selectFrom("task")
      .select(TASK_FIELDS)
      .where("task.org_id", "=", orgId)
      .where("task.owner", "=", owner)
      .where("task.id", "in", taskIds)
      .orderBy("task.id")
      .execute();
    return rows.map(argsOf);
  }

  public async uploadCount(scope: TaskUploadScope): Promise<number> {
    const row = await this.inScope(scope)
      .select((eb) => eb.fn.countAll<number | string>().as("count"))
      .executeTakeFirstOrThrow();
    return Number(row.count);
  }

  public async outboxPage(
    { orgId, owner, ids }: SyncOutboxPageInput,
    limit: number,
  ): Promise<TaskOutboxEntry[]> {
    const rows = await this.db
      .selectFrom("task_outbox")
      .innerJoin("task", "task.id", "task_outbox.task_id")
      .select([...TASK_FIELDS, "task_outbox.revision"])
      .where("task_outbox.org_id", "=", orgId)
      .where("task.owner", "=", owner)
      .$if(ids !== undefined, (query) =>
        query.where("task_outbox.task_id", "in", ids ?? []),
      )
      .orderBy("task.updated_at")
      .orderBy("task.id")
      .limit(limit)
      .execute();
    return rows.map(({ revision, ...row }) => ({
      args: argsOf(row),
      revision,
    }));
  }

  public async acknowledge(
    writer: SyncWriter,
    sent: readonly TaskSent[],
  ): Promise<void> {
    if (sent.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("task_outbox")
      .where("org_id", "=", writer.orgId)
      .where("task_id", "in", this.tasksOf(writer))
      .where((where) =>
        where.or(
          sent.map(({ id, revision }) =>
            where.and([
              where("task_id", "=", id),
              where("revision", "=", revision),
            ]),
          ),
        ),
      )
      .execute();
  }

  public async drop(writer: SyncWriter, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("task_outbox")
      .where("org_id", "=", writer.orgId)
      .where("task_id", "in", ids)
      .where("task_id", "in", this.tasksOf(writer))
      .execute();
  }

  public async requeue(
    writer: SyncWriter,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .insertInto("task_outbox")
      .columns(["org_id", "task_id", "revision"])
      .expression(
        this.tasksOf(writer)
          .clearSelect()
          .select(["task.org_id", "task.id", sql.lit(1).as("revision")])
          .where("task.id", "in", ids),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "task_id"]).doNothing(),
      )
      .execute();
  }

  private tasksOf({ orgId, owner }: SyncWriter) {
    return this.db
      .selectFrom("task")
      .select("task.id")
      .where("task.org_id", "=", orgId)
      .where("task.owner", "=", owner);
  }

  private inScope({ orgId, owner, since }: TaskUploadScope) {
    return this.db
      .selectFrom("task")
      .where("task.org_id", "=", orgId)
      .where("task.owner", "=", owner)
      .$if(since === null, (query) =>
        query.where("task.deleted_at", "is", null),
      )
      .$if(since !== null, (query) =>
        query.where("task.updated_at", ">=", since ?? new Date(0)),
      );
  }
}
