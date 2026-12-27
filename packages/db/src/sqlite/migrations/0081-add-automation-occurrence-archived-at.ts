import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("automation_occurrence")
    .addColumn("archived_at", "text")
    .execute();
  await db.schema
    .createIndex("automation_occurrence_archived_index")
    .on("automation_occurrence")
    .columns(["archived_at", "automation_id"])
    .execute();
}
