import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("task_label_found")
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("key", "text", (column) => column.notNull())
    .addColumn("value", "text")
    .addColumn("found_by", "text", (column) => column.notNull())
    .addColumn("run_id", "text")
    .addColumn("found_at", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("task_label_found_pk", ["task_id", "key"])
    .modifyEnd(sql`strict`)
    .execute();
}
