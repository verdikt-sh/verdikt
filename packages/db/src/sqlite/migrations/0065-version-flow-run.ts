import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("flow_run")
    .addColumn("version", "integer", (column) => column.notNull().defaultTo(1))
    .execute();
  await db.schema
    .alterTable("flow_run_step")
    .addColumn("skipped_at", "text")
    .execute();
  await db.schema
    .alterTable("flow_run_step")
    .addColumn("workflow_session_id", "text")
    .execute();
  await db.schema
    .alterTable("session")
    .addColumn("first_started_at", "text")
    .execute();
  await db.schema
    .alterTable("lane_worktree")
    .addColumn("state_paths", "text")
    .execute();
}
