import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  NOTIFICATION_DB,
  type NotificationDb,
} from "@repo/core/modules/notification/database/notification.tables";
import type {
  CommentsOfOrganisation,
  NotifiedCommentCursorRepositoryPort,
} from "@repo/core/modules/notification/database/notified-comment-cursor/notified-comment-cursor.repository.port";
import { NotifiedCommentCursorAggregate } from "@repo/core/modules/notification/domain/notified-comment-cursor/notified-comment-cursor.aggregate";
import { NotifiedCommentCursorMapper } from "@repo/core/modules/notification/mappers/notified-comment-cursor.mapper";

@Injectable()
export class NotifiedCommentCursorRepository implements NotifiedCommentCursorRepositoryPort {
  readonly #mapper = new NotifiedCommentCursorMapper();

  public constructor(
    @Inject(NOTIFICATION_DB) private readonly db: NotificationDb,
  ) {}

  public async findAll(): Promise<NotifiedCommentCursorAggregate[]> {
    const rows = await this.db
      .selectFrom("notified_comment_cursor")
      .selectAll()
      .orderBy("org_id", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    id: AggregateID,
  ): Promise<NotifiedCommentCursorAggregate | null> {
    const row = await this.db
      .selectFrom("notified_comment_cursor")
      .selectAll()
      .where("org_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async getKnowing({
    orgId,
    commentIds,
  }: CommentsOfOrganisation): Promise<NotifiedCommentCursorAggregate | null> {
    const row = await this.db
      .selectFrom("notified_comment_cursor")
      .selectAll()
      .where("org_id", "=", orgId)
      .executeTakeFirst();
    if (row === undefined) {
      return null;
    }
    const notified = await this.db
      .selectFrom("notified_comment")
      .select("comment_id")
      .where("org_id", "=", orgId)
      .where("comment_id", "in", ["", ...commentIds])
      .execute();
    return this.#mapper.toDomain(
      row,
      notified.map(({ comment_id }) => comment_id),
    );
  }

  public async save(
    cursors:
      | NotifiedCommentCursorAggregate
      | readonly NotifiedCommentCursorAggregate[],
  ): Promise<void> {
    const saved =
      cursors instanceof NotifiedCommentCursorAggregate ? [cursors] : cursors;
    const rows = saved.map((cursor) => this.#mapper.toPersistence(cursor));
    const notified = saved.flatMap((cursor) =>
      this.#mapper.notifiedToPersistence(cursor),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("notified_comment_cursor")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("org_id").doUpdateSet((excluded) => ({
            seq: excluded.ref("excluded.seq"),
            updated_at: excluded.ref("excluded.updated_at"),
          })),
        )
        .execute();
      if (notified.length > 0) {
        await trx
          .insertInto("notified_comment")
          .values(notified)
          .onConflict((conflict) =>
            conflict.columns(["org_id", "comment_id"]).doNothing(),
          )
          .execute();
      }
    });
  }

  public async delete(
    cursor: NotifiedCommentCursorAggregate,
  ): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("notified_comment_cursor")
          .where("org_id", "=", cursor.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
