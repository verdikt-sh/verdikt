import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db
    .insertInto("notified_comment")
    .columns(["org_id", "comment_id"])
    .expression((eb) =>
      eb
        .selectFrom("member_comment")
        .select(["member_comment.org_id", "member_comment.id"])
        .where("member_comment.deleted_at", "is", null)
        .where((where) =>
          where.or([
            where(
              "member_comment.thread_id",
              "in",
              where.selectFrom("comment_thread").select("comment_thread.id"),
            ),
            where(
              "member_comment.thread_id",
              "in",
              where.selectFrom("comment").select("comment.thread_id"),
            ),
            where(
              "member_comment.thread_id",
              "in",
              where
                .selectFrom("member_comment_thread")
                .innerJoin("task", "task.id", "member_comment_thread.task_id")
                .select("member_comment_thread.id"),
            ),
          ]),
        ),
    )
    .execute();
}
