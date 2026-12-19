import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("flow_run_step")
    .addColumn("answer_json", "text")
    .execute();
  await db.schema
    .alterTable("flow_run_step")
    .addColumn("notify_failed_at", "text")
    .execute();
}
