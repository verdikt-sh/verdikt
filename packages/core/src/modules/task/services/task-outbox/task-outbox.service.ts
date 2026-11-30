import { Inject, Injectable } from "@nestjs/common";
import type { SyncOutbox, SyncWriter } from "@repo/core/libs/sync/sync-outbox";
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
import type { Selectable } from "kysely";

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

  public constructor(@Inject(TASK_DB) private readonly db: TaskDb) {}

  public async open(orgId: string): Promise<void> {
    await this.db
      .deleteFrom("task_outbox_target")
      .where("org_id", "<>", orgId)
      .execute();
    await this.db
      .insertInto("task_outbox_target")
      .values({ org_id: orgId })
      .onConflict((conflict) => conflict.column("org_id").doNothing())
      .execute();
  }

  public async close(): Promise<void> {
    await this.db.deleteFrom("task_outbox_target").execute();
  }

  public async waiting(orgId: string): Promise<number> {
    const row = await this.db
      .selectFrom("task_outbox")
      .select((eb) => eb.fn.countAll<number | string>().as("waiting"))
      .where("org_id", "=", orgId)
      .executeTakeFirstOrThrow();
    return Number(row.waiting);
  }

  public async restamp(
    { orgId, owner }: SyncWriter,
    limit: number,
  ): Promise<boolean> {
    await this.db
      .updateTable("task")
      .set({ org_id: orgId, owner })
      .where("id", "in", (eb) =>
        eb
          .selectFrom("task")
          .select("id")
          .where((where) =>
            where.or([
              where("org_id", "<>", orgId),
              where("owner", "<>", owner),
            ]),
          )
          .orderBy("id")
          .limit(limit),
      )
      .execute();
    const left = await this.db
      .selectFrom("task")
      .select("id")
      .where((where) =>
        where.or([where("org_id", "<>", orgId), where("owner", "<>", owner)]),
      )
      .limit(1)
      .executeTakeFirst();
    return left !== undefined;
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

  public async uploadCount(scope: TaskUploadScope): Promise<number> {
    const row = await this.inScope(scope)
      .select((eb) => eb.fn.countAll<number | string>().as("count"))
      .executeTakeFirstOrThrow();
    return Number(row.count);
  }

  public async outboxPage(
    orgId: string,
    limit: number,
  ): Promise<TaskOutboxEntry[]> {
    const rows = await this.db
      .selectFrom("task_outbox")
      .innerJoin("task", "task.id", "task_outbox.task_id")
      .select([...TASK_FIELDS, "task_outbox.revision"])
      .where("task_outbox.org_id", "=", orgId)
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
    orgId: string,
    sent: readonly TaskSent[],
  ): Promise<void> {
    if (sent.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("task_outbox")
      .where("org_id", "=", orgId)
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

  public async drop(orgId: string, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("task_outbox")
      .where("org_id", "=", orgId)
      .where("task_id", "in", ids)
      .execute();
  }

  private inScope({ orgId, since }: TaskUploadScope) {
    return this.db
      .selectFrom("task")
      .where("task.org_id", "=", orgId)
      .$if(since === null, (query) =>
        query.where("task.deleted_at", "is", null),
      )
      .$if(since !== null, (query) =>
        query.where("task.updated_at", ">", since ?? new Date(0)),
      );
  }
}
