import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("known_label_name")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("key", "text", (column) => column.notNull())
    .addColumn("value", "text")
    .addColumn("to_key", "text")
    .addColumn("to_value", "text")
    .addColumn("hidden_before", "text")
    .addColumn("set_by", "text", (column) => column.notNull())
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .addColumn("deleted_at", "text")
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("known_label_name_org_id_index")
    .on("known_label_name")
    .columns(["org_id"])
    .execute();
}
