import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("notifier_tool")
    .addColumn("name", "text", (column) => column.primaryKey().notNull())
    .addColumn("sends", "text", (column) => column.notNull())
    .addColumn("answers", "integer", (column) => column.notNull())
    .addColumn("replies", "integer", (column) => column.notNull())
    .addColumn("muted_repos", "text", (column) => column.notNull())
    .addColumn("events", "text", (column) => column.notNull())
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}
