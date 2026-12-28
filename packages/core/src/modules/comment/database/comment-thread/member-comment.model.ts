import type {
  Bumped,
  CommentTables,
} from "@repo/core/modules/comment/database/comment-thread/comment-thread.model";
import type { MemberCommentTable } from "@repo/db/sqlite/tables/member-comment.table";
import {
  type Insertable,
  type InsertQueryBuilder,
  type InsertResult,
  type OnConflictBuilder,
  sql,
} from "kysely";

type MemberCommentInsert = InsertQueryBuilder<
  CommentTables,
  "member_comment",
  InsertResult
>;

function updateMemberComment(
  conflict: OnConflictBuilder<CommentTables, "member_comment">,
): Bumped<"member_comment"> {
  return conflict.column("id").doUpdateSet((update) => ({
    org_id: update.ref("excluded.org_id"),
    owner: update.ref("excluded.owner"),
    thread_id: update.ref("excluded.thread_id"),
    body: update.ref("excluded.body"),
    edited_at: update.ref("excluded.edited_at"),
    created_at: update.ref("excluded.created_at"),
    updated_at: update.ref("excluded.updated_at"),
    deleted_at: update.ref("excluded.deleted_at"),
    written_with: sql<
      string | null
    >`coalesce(excluded.written_with, case when member_comment.body = excluded.body then member_comment.written_with end)`,
  }));
}

export function writtenOver(
  comments: readonly Insertable<MemberCommentTable>[],
): (insert: MemberCommentInsert) => MemberCommentInsert {
  return (insert) => insert.values(comments).onConflict(updateMemberComment);
}
