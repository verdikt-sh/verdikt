import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("conversation_copy")
    .addColumn("replaced_ids_json", "text")
    .execute();
}
