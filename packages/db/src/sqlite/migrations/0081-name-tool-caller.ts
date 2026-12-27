import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("tool_call")
    .addColumn("caller_name", "text")
    .execute();
}
