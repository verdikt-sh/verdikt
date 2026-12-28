import { Inject, Injectable } from "@nestjs/common";
import type {
  SyncOutbox,
  SyncOutboxPageInput,
  SyncSent,
  SyncUploadPageInput,
  SyncUploadScope,
  SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import { ANCHOR } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import { CommentOutboxQueueService } from "@repo/core/modules/comment/services/comment-outbox-queue/comment-outbox-queue.service";
import type {
  CommentOutboxEntry,
  CommentThreadSaveArgs,
} from "@repo/core/modules/comment/services/comment-outbox/comment-outbox.types";
import type { CommentThreadTable } from "@repo/db/synced/tables/comment-thread.table";
import type { Selectable } from "kysely";

const THREAD_FIELDS = [
  "comment_thread.id",
  "comment_thread.visibility",
  "comment_thread.created_at",
  "comment_thread.updated_at",
  "comment_thread.deleted_at",
  "comment_thread.task_id",
  "comment_thread.path",
  "comment_thread.anchor_json",
  "comment_thread.resolved_at",
  "comment_thread.resolved_by",
] as const;

function threadArgsOf(
  row: Omit<Selectable<CommentThreadTable>, "org_id" | "owner">,
): CommentThreadSaveArgs {
  return {
    id: row.id,
    visibility: row.visibility,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    deletedAt: row.deleted_at?.toISOString() ?? null,
    taskId: row.task_id,
    path: row.path,
    anchor: ANCHOR.parse(row.anchor_json),
    resolvedAt: row.resolved_at?.toISOString() ?? null,
    resolvedBy: row.resolved_by,
  };
}

@Injectable()
export class CommentThreadOutboxService implements SyncOutbox<CommentThreadSaveArgs> {
  public readonly name = "commentThread.save";

  public readonly pageMax = null;

  public constructor(
    @Inject(COMMENT_DB) private readonly db: CommentDb,
    private readonly queue: CommentOutboxQueueService,
  ) {}

  public open(orgId: string): Promise<void> {
    return this.queue.open(orgId);
  }

  public close(orgId: string): Promise<void> {
    return this.queue.close(orgId);
  }

  public waiting(writer: SyncWriter): Promise<number> {
    return this.queue.waiting({
      orgId: writer.orgId,
      owner: writer.owner,
      kind: "thread",
    });
  }

  public async uploadPage({
    after,
    limit,
    ...scope
  }: SyncUploadPageInput): Promise<CommentThreadSaveArgs[]> {
    const since = after?.updatedAt ?? new Date(0);
    const rows = await this.inScope(scope)
      .select(THREAD_FIELDS)
      .$if(after !== null, (query) =>
        query.where((where) =>
          where.or([
            where("comment_thread.updated_at", ">", since),
            where.and([
              where("comment_thread.updated_at", "=", since),
              where("comment_thread.id", ">", after?.id ?? ""),
            ]),
          ]),
        ),
      )
      .orderBy("comment_thread.updated_at")
      .orderBy("comment_thread.id")
      .limit(limit)
      .execute();
    return rows.map(threadArgsOf);
  }

  public async rowsOfTasks(
    { orgId, owner }: SyncWriter,
    taskIds: readonly string[],
  ): Promise<CommentThreadSaveArgs[]> {
    const rows = await this.db
      .selectFrom("comment_thread")
      .select(THREAD_FIELDS)
      .where("comment_thread.org_id", "=", orgId)
      .where("comment_thread.owner", "=", owner)
      .where("comment_thread.task_id", "in", taskIds)
      .orderBy("comment_thread.id")
      .execute();
    return rows.map(threadArgsOf);
  }

  public async uploadCount(scope: SyncUploadScope): Promise<number> {
    const row = await this.inScope(scope)
      .select((eb) => eb.fn.countAll<number | string>().as("count"))
      .executeTakeFirstOrThrow();
    return Number(row.count);
  }

  public async outboxPage(
    { orgId, owner, ids }: SyncOutboxPageInput,
    limit: number,
  ): Promise<CommentOutboxEntry<"thread">[]> {
    const rows = await this.db
      .selectFrom("comment_outbox")
      .innerJoin("comment_thread", "comment_thread.id", "comment_outbox.row_id")
      .select([...THREAD_FIELDS, "comment_outbox.revision"])
      .where("comment_outbox.org_id", "=", orgId)
      .where("comment_outbox.kind", "=", "thread")
      .$if(ids !== undefined, (query) =>
        query.where("comment_outbox.row_id", "in", ids ?? []),
      )
      .where("comment_thread.owner", "=", owner)
      .orderBy("comment_thread.updated_at")
      .orderBy("comment_thread.id")
      .limit(limit)
      .execute();
    return rows.map(({ revision, ...row }) => ({
      args: threadArgsOf(row),
      revision,
    }));
  }

  public acknowledge(
    writer: SyncWriter,
    sent: readonly SyncSent[],
  ): Promise<void> {
    return this.queue.acknowledge(
      { orgId: writer.orgId, owner: writer.owner, kind: "thread" },
      sent,
    );
  }

  public drop(writer: SyncWriter, ids: readonly string[]): Promise<void> {
    return this.queue.drop(
      { orgId: writer.orgId, owner: writer.owner, kind: "thread" },
      ids,
    );
  }

  public requeue(writer: SyncWriter, ids: readonly string[]): Promise<void> {
    return this.queue.requeue(
      { orgId: writer.orgId, owner: writer.owner, kind: "thread" },
      ids,
    );
  }

  private inScope({ orgId, owner, since }: SyncUploadScope) {
    return this.db
      .selectFrom("comment_thread")
      .where("comment_thread.org_id", "=", orgId)
      .where("comment_thread.owner", "=", owner)
      .$if(since === null, (query) =>
        query.where("comment_thread.deleted_at", "is", null),
      )
      .$if(since !== null, (query) =>
        query.where("comment_thread.updated_at", ">=", since ?? new Date(0)),
      );
  }
}
