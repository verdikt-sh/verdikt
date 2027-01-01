import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("member_document_copy")
    .addColumn("last_opened_at", "text")
    .execute();
  await db.schema
    .alterTable("member_document_copy")
    .addColumn("size", "integer")
    .execute();
  await db.schema
    .createTable("member_document_released")
    .addColumn("document_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("released_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}
