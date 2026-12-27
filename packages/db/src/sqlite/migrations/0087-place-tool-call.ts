import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("tool_call")
    .addColumn("step_attempt", "integer")
    .execute();
  await db.schema
    .alterTable("tool_call")
    .addColumn("runs_in", "text")
    .execute();
}
