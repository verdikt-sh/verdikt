import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { NotifiedCommentCursorAggregate } from "@repo/core/modules/notification/domain/notified-comment-cursor/notified-comment-cursor.aggregate";
import type { NotifiedCommentCursorTable } from "@repo/db/sqlite/tables/notified-comment-cursor.table";
import type { NotifiedCommentTable } from "@repo/db/sqlite/tables/notified-comment.table";
import type { Insertable, Selectable } from "kysely";

export class NotifiedCommentCursorMapper implements PersistenceMapper<
  NotifiedCommentCursorAggregate,
  NotifiedCommentCursorTable
> {
  public toDomain(
    row: Selectable<NotifiedCommentCursorTable>,
    notified: readonly string[] = [],
  ): NotifiedCommentCursorAggregate {
    return new NotifiedCommentCursorAggregate({
      id: row.org_id,
      props: { seq: row.seq, notified: new Set(notified) },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(
    cursor: NotifiedCommentCursorAggregate,
  ): Insertable<NotifiedCommentCursorTable> {
    return {
      org_id: cursor.orgId,
      seq: cursor.seq,
      created_at: cursor.createdAt,
      updated_at: cursor.updatedAt,
    };
  }

  public notifiedToPersistence(
    cursor: NotifiedCommentCursorAggregate,
  ): Insertable<NotifiedCommentTable>[] {
    return [...cursor.notified].map((commentId) => ({
      org_id: cursor.orgId,
      comment_id: commentId,
    }));
  }
}
