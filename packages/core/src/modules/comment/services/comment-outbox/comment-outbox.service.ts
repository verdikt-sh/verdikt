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
import { CommentOutboxQueueService } from "@repo/core/modules/comment/services/comment-outbox-queue/comment-outbox-queue.service";
import type {
  CommentOutboxEntry,
  CommentSaveArgs,
} from "@repo/core/modules/comment/services/comment-outbox/comment-outbox.types";
import type { CommentTable } from "@repo/db/synced/tables/comment.table";
import type { Selectable } from "kysely";

const COMMENT_FIELDS = [
  "comment.id",
  "comment.visibility",
  "comment.created_at",
  "comment.updated_at",
  "comment.deleted_at",
  "comment.thread_id",
  "comment.body",
  "comment.edited_at",
  "comment.written_with",
] as const;

function commentArgsOf(
  row: Omit<Selectable<CommentTable>, "org_id" | "owner">,
): CommentSaveArgs {
  return {
    id: row.id,
    visibility: row.visibility,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    deletedAt: row.deleted_at?.toISOString() ?? null,
    threadId: row.thread_id,
    body: row.body,
    editedAt: row.edited_at?.toISOString() ?? null,
    writtenWith: row.written_with,
  };
}

@Injectable()
export class CommentOutboxService implements SyncOutbox<CommentSaveArgs> {
  public readonly name = "comment.save";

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
      kind: "comment",
    });
  }

  public async uploadPage({
    after,
    limit,
    ...scope
  }: SyncUploadPageInput): Promise<CommentSaveArgs[]> {
    const since = after?.updatedAt ?? new Date(0);
    const rows = await this.inScope(scope)
      .select(COMMENT_FIELDS)
      .$if(after !== null, (query) =>
        query.where((where) =>
          where.or([
            where("comment.updated_at", ">", since),
            where.and([
              where("comment.updated_at", "=", since),
              where("comment.id", ">", after?.id ?? ""),
            ]),
          ]),
        ),
      )
      .orderBy("comment.updated_at")
      .orderBy("comment.id")
      .limit(limit)
      .execute();
    return rows.map(commentArgsOf);
  }

  public async rowsOfTasks(
    { orgId, owner }: SyncWriter,
    taskIds: readonly string[],
  ): Promise<CommentSaveArgs[]> {
    const rows = await this.db
      .selectFrom("comment")
      .select(COMMENT_FIELDS)
      .where("comment.org_id", "=", orgId)
      .where("comment.owner", "=", owner)
      .where((where) =>
        where.or([
          where(
            "comment.thread_id",
            "in",
            where
              .selectFrom("comment_thread")
              .select("id")
              .where("task_id", "in", taskIds),
          ),
          where(
            "comment.thread_id",
            "in",
            where
              .selectFrom("member_comment_thread")
              .select("id")
              .where("task_id", "in", taskIds),
          ),
        ]),
      )
      .orderBy("comment.id")
      .execute();
    return rows.map(commentArgsOf);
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
  ): Promise<CommentOutboxEntry<"comment">[]> {
    const rows = await this.db
      .selectFrom("comment_outbox")
      .innerJoin("comment", "comment.id", "comment_outbox.row_id")
      .select([...COMMENT_FIELDS, "comment_outbox.revision"])
      .where("comment_outbox.org_id", "=", orgId)
      .where("comment_outbox.kind", "=", "comment")
      .$if(ids !== undefined, (query) =>
        query.where("comment_outbox.row_id", "in", ids ?? []),
      )
      .where("comment.owner", "=", owner)
      .orderBy("comment.updated_at")
      .orderBy("comment.id")
      .limit(limit)
      .execute();
    return rows.map(({ revision, ...row }) => ({
      args: commentArgsOf(row),
      revision,
    }));
  }

  public acknowledge(
    writer: SyncWriter,
    sent: readonly SyncSent[],
  ): Promise<void> {
    return this.queue.acknowledge(
      { orgId: writer.orgId, owner: writer.owner, kind: "comment" },
      sent,
    );
  }

  public drop(writer: SyncWriter, ids: readonly string[]): Promise<void> {
    return this.queue.drop(
      { orgId: writer.orgId, owner: writer.owner, kind: "comment" },
      ids,
    );
  }

  public requeue(writer: SyncWriter, ids: readonly string[]): Promise<void> {
    return this.queue.requeue(
      { orgId: writer.orgId, owner: writer.owner, kind: "comment" },
      ids,
    );
  }

  private inScope({ orgId, owner, since }: SyncUploadScope) {
    return this.db
      .selectFrom("comment")
      .innerJoin("comment_thread", "comment_thread.id", "comment.thread_id")
      .where("comment.org_id", "=", orgId)
      .where("comment.owner", "=", owner)
      .$if(since === null, (query) =>
        query
          .where("comment.deleted_at", "is", null)
          .where("comment_thread.deleted_at", "is", null),
      )
      .$if(since !== null, (query) =>
        query.where("comment.updated_at", ">=", since ?? new Date(0)),
      );
  }
}
