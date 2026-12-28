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
  CommentResolutionEntry,
  CommentResolveArgs,
} from "@repo/core/modules/comment/services/comment-outbox/comment-outbox.types";

@Injectable()
export class CommentResolutionOutboxService implements SyncOutbox<CommentResolveArgs> {
  public readonly name = "commentThread.resolve";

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

  public async waiting({ orgId }: SyncWriter): Promise<number> {
    const row = await this.db
      .selectFrom("comment_resolution_outbox")
      .select((eb) => eb.fn.countAll<number | string>().as("waiting"))
      .where("org_id", "=", orgId)
      .executeTakeFirstOrThrow();
    return Number(row.waiting);
  }

  public uploadPage(
    _input: SyncUploadPageInput,
  ): Promise<CommentResolveArgs[]> {
    return Promise.resolve([]);
  }

  public uploadCount(_scope: SyncUploadScope): Promise<number> {
    return Promise.resolve(0);
  }

  public async outboxPage(
    { orgId, ids }: SyncOutboxPageInput,
    limit: number,
  ): Promise<CommentResolutionEntry[]> {
    const rows = await this.db
      .selectFrom("comment_resolution_outbox")
      .selectAll()
      .where("org_id", "=", orgId)
      .$if(ids !== undefined, (query) =>
        query.where("thread_id", "in", ids ?? []),
      )
      .orderBy("updated_at")
      .orderBy("thread_id")
      .limit(limit)
      .execute();
    return rows.map((row) => ({
      args: {
        id: row.thread_id,
        resolvedAt: row.resolved_at?.toISOString() ?? null,
        updatedAt: row.updated_at.toISOString(),
      },
      revision: row.revision,
    }));
  }

  public async idsOfTasks(
    orgId: string,
    taskIds: readonly string[],
  ): Promise<string[]> {
    const rows = await this.db
      .selectFrom("comment_resolution_outbox")
      .innerJoin(
        "member_comment_thread",
        "member_comment_thread.id",
        "comment_resolution_outbox.thread_id",
      )
      .select("comment_resolution_outbox.thread_id")
      .where("comment_resolution_outbox.org_id", "=", orgId)
      .where("member_comment_thread.task_id", "in", taskIds)
      .execute();
    return rows.map(({ thread_id: threadId }) => threadId);
  }

  public async acknowledge(
    { orgId }: SyncWriter,
    sent: readonly SyncSent[],
  ): Promise<void> {
    if (sent.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("comment_resolution_outbox")
      .where("org_id", "=", orgId)
      .where((where) =>
        where.or(
          sent.map(({ id, revision }) =>
            where.and([
              where("thread_id", "=", id),
              where("revision", "=", revision),
            ]),
          ),
        ),
      )
      .execute();
  }

  public async drop(
    { orgId }: SyncWriter,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("comment_resolution_outbox")
      .where("org_id", "=", orgId)
      .where("thread_id", "in", ids)
      .execute();
  }

  public requeue(_writer: SyncWriter, _ids: readonly string[]): Promise<void> {
    return Promise.resolve();
  }
}
