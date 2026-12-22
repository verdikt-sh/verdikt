import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("flow_run")
    .addColumn("parent_run_id", "text")
    .execute();
  await db.schema
    .alterTable("flow_run")
    .addColumn("parent_seq", "integer")
    .execute();
  await db.schema
    .alterTable("flow_run_step")
    .addColumn("rerun_at", "text")
    .execute();
}
