import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("sync_unsent_write")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("name", "text", (column) => column.notNull())
    .addColumn("row_id", "text", (column) => column.notNull())
    .addColumn("owner", "text", (column) => column.notNull())
    .addColumn("revision", "integer", (column) => column.notNull())
    .addColumn("row_updated_at", "text", (column) => column.notNull())
    .addColumn("reason", "text", (column) => column.notNull())
    .addColumn("attempts", "integer", (column) => column.notNull())
    .addColumn("first_failed_at", "text", (column) => column.notNull())
    .addColumn("next_attempt_at", "text")
    .addColumn("shown", "integer", (column) => column.notNull())
    .addColumn("overtaken", "integer", (column) => column.notNull())
    .addColumn("overtaken_args_json", "text")
    .addColumn("updated_at", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("sync_unsent_write_pk", [
      "org_id",
      "name",
      "row_id",
      "overtaken",
    ])
    .modifyEnd(sql`strict`)
    .execute();
}
