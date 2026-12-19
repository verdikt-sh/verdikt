import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("flow_run")
    .addColumn("paused_at", "text")
    .execute();
}
