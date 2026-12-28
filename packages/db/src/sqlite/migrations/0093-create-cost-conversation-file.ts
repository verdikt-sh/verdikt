import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("cost_conversation_file")
    .addColumn("session_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("conversation_file", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}
