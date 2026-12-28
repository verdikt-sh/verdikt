import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("friction")
    .addColumn("agent", "text")
    .addColumn("agent_version", "text")
    .execute();
}
