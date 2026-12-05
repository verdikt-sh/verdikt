import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way; its insert builder has no `union all` source for the marks of the comments already there.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("comment_read_mark")
    .addColumn("thread_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("comment_id", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await sql`insert into comment_read_mark (thread_id, comment_id) select thread_id, max(id) from (select id, thread_id from comment union all select id, thread_id from member_comment) group by thread_id`.execute(
    db,
  );
}
