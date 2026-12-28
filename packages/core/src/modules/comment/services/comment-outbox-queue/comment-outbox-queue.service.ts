import { Inject, Injectable } from "@nestjs/common";
import type { SyncSent, SyncWriter } from "@repo/core/libs/sync/sync-outbox";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import type { CommentKind } from "@repo/core/modules/comment/services/comment-outbox/comment-outbox.types";
import { sql } from "kysely";

type CommentQueue = SyncWriter & { kind: CommentKind };

@Injectable()
export class CommentOutboxQueueService {
  public constructor(@Inject(COMMENT_DB) private readonly db: CommentDb) {}

  public async open(orgId: string): Promise<void> {
    await this.db
      .insertInto("comment_outbox_target")
      .values({ org_id: orgId })
      .onConflict((conflict) => conflict.column("org_id").doNothing())
      .execute();
  }

  public async close(orgId: string): Promise<void> {
    await this.db
      .deleteFrom("comment_outbox_target")
      .where("org_id", "=", orgId)
      .execute();
  }

  public async waiting(queue: CommentQueue): Promise<number> {
    const row = await this.db
      .selectFrom("comment_outbox")
      .select((eb) => eb.fn.countAll<number | string>().as("waiting"))
      .where("org_id", "=", queue.orgId)
      .where("kind", "=", queue.kind)
      .where("row_id", "in", this.rowsOf(queue))
      .executeTakeFirstOrThrow();
    return Number(row.waiting);
  }

  public async acknowledge(
    queue: CommentQueue,
    sent: readonly SyncSent[],
  ): Promise<void> {
    if (sent.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("comment_outbox")
      .where("org_id", "=", queue.orgId)
      .where("kind", "=", queue.kind)
      .where("row_id", "in", this.rowsOf(queue))
      .where((where) =>
        where.or(
          sent.map(({ id, revision }) =>
            where.and([
              where("row_id", "=", id),
              where("revision", "=", revision),
            ]),
          ),
        ),
      )
      .execute();
  }

  public async drop(
    queue: CommentQueue,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("comment_outbox")
      .where("org_id", "=", queue.orgId)
      .where("kind", "=", queue.kind)
      .where("row_id", "in", ids)
      .where("row_id", "in", this.rowsOf(queue))
      .execute();
  }

  public async requeue(
    queue: CommentQueue,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .insertInto("comment_outbox")
      .columns(["org_id", "kind", "row_id", "revision"])
      .expression(
        this.rowsOf(queue)
          .clearSelect()
          .select([
            "org_id",
            sql.lit(queue.kind).as("kind"),
            "id",
            sql.lit(1).as("revision"),
          ])
          .where("id", "in", ids),
      )
      .onConflict((conflict) =>
        conflict.columns(["org_id", "kind", "row_id"]).doNothing(),
      )
      .execute();
  }

  private rowsOf({ orgId, owner, kind }: CommentQueue) {
    const table = kind === "thread" ? "comment_thread" : "comment";
    return this.db
      .selectFrom(table)
      .select("id")
      .where("org_id", "=", orgId)
      .where("owner", "=", owner);
  }
}
