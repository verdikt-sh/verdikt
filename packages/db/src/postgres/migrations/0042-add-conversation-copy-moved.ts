import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("conversation_copy")
    .addColumn("moved_at", "timestamptz")
    .execute();
}
