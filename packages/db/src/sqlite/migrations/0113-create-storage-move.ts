import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("storage_move")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("kind", "text", (column) => column.notNull())
    .addColumn("item_id", "text", (column) => column.notNull())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("name", "text", (column) => column.notNull())
    .addColumn("bytes", "integer", (column) => column.notNull())
    .addColumn("state", "text", (column) => column.notNull())
    .addColumn("reason", "text")
    .addColumn("proof_json", "text")
    .addColumn("rolled_back_at", "text")
    .addColumn("leaves_at", "text")
    .addColumn("moved_at", "text")
    .addColumn("told_copy_id", "text")
    .addColumn("agent_files", "text", (column) => column.notNull())
    .addColumn("is_lost", "integer", (column) => column.notNull())
    .addColumn("looked_at", "text")
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("storage_move_item_index")
    .on("storage_move")
    .columns(["kind", "item_id"])
    .unique()
    .execute();
}
