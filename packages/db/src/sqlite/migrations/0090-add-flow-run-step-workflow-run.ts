import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("flow_run_step")
    .addColumn("workflow_run_id", "text")
    .execute();
}
