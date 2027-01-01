import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "strftime is SQLite's own function, which writes the time of the migration as the app writes its times.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db
    .updateTable("member_document_copy")
    .set({ last_opened_at: sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` })
    .execute();
}
