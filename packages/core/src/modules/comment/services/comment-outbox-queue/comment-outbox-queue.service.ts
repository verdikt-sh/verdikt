import { Inject, Injectable } from "@nestjs/common";
import type { SyncSent } from "@repo/core/libs/sync/sync-outbox";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import type { CommentKind } from "@repo/core/modules/comment/services/comment-outbox/comment-outbox.types";

type CommentQueue = { orgId: string; kind: CommentKind };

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

  public async waiting({ orgId, kind }: CommentQueue): Promise<number> {
    const row = await this.db
      .selectFrom("comment_outbox")
      .select((eb) => eb.fn.countAll<number | string>().as("waiting"))
      .where("org_id", "=", orgId)
      .where("kind", "=", kind)
      .executeTakeFirstOrThrow();
    return Number(row.waiting);
  }

  public async acknowledge(
    { orgId, kind }: CommentQueue,
    sent: readonly SyncSent[],
  ): Promise<void> {
    if (sent.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("comment_outbox")
      .where("org_id", "=", orgId)
      .where("kind", "=", kind)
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
    { orgId, kind }: CommentQueue,
    ids: readonly string[],
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .deleteFrom("comment_outbox")
      .where("org_id", "=", orgId)
      .where("kind", "=", kind)
      .where("row_id", "in", ids)
      .execute();
  }
}
