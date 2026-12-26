import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("conversation_copy")
    .addColumn("deletion_asked_at", "timestamptz")
    .execute();
}
