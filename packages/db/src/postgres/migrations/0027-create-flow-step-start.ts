import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("flow_step_start")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("id", "text", (column) => column.notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("at", "timestamptz", (column) => column.notNull())
    .addColumn("flow", "text", (column) => column.notNull())
    .addColumn("flow_level", "text", (column) => column.notNull())
    .addColumn("run", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("step", "integer", (column) => column.notNull())
    .addColumn("steps", "integer", (column) => column.notNull())
    .addColumn("repo", "text")
    .addColumn("created_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("flow_step_start_pkey", ["org_id", "id"])
    .execute();
  await db.schema
    .createIndex("flow_step_start_org_at_index")
    .on("flow_step_start")
    .columns(["org_id", "at"])
    .execute();
}
