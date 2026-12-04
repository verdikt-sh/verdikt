import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  NOTIFICATION_DB,
  type NotificationDb,
} from "@repo/core/modules/notification/database/notification.tables";
import type { NotifiedCommentCursorRepositoryPort } from "@repo/core/modules/notification/database/notified-comment-cursor/notified-comment-cursor.repository.port";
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

  public async save(
    cursors:
      | NotifiedCommentCursorAggregate
      | readonly NotifiedCommentCursorAggregate[],
  ): Promise<void> {
    const rows = (
      cursors instanceof NotifiedCommentCursorAggregate ? [cursors] : cursors
    ).map((cursor) => this.#mapper.toPersistence(cursor));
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
