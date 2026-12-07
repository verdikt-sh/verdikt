import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("flow_run")
    .addColumn("next_session_id", "text")
    .execute();
}
