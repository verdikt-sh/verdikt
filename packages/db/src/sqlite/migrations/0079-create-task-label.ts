import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("task_label")
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("key", "text", (column) => column.notNull())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("value", "text")
    .addColumn("origin_kind", "text", (column) => column.notNull())
    .addColumn("origin_name", "text")
    .addColumn("run_id", "text")
    .addColumn("set_by", "text", (column) => column.notNull())
    .addColumn("set_at", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("task_label_pk", ["task_id", "key"])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("task_label_org_id_index")
    .on("task_label")
    .columns(["org_id"])
    .execute();
}
