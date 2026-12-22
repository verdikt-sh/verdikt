import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("flow_run_step")
    .addColumn("budget_reached_at", "text")
    .execute();
}
