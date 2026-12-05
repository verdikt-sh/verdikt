import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("session")
    .addColumn("pending_prompt", "text")
    .execute();
  await db.schema
    .alterTable("session")
    .addColumn("step_instruction", "text")
    .execute();
  await db.schema
    .alterTable("session")
    .addColumn("step_index", "integer")
    .execute();
}
