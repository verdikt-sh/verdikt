import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("notified_comment")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("comment_id", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("notified_comment_pk", ["org_id", "comment_id"])
    .modifyEnd(sql`strict`)
    .execute();
}
