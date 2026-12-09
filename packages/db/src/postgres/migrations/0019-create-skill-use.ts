import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("skill_use")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("id", "text", (column) => column.notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("at", "timestamptz", (column) => column.notNull())
    .addColumn("skill", "text", (column) => column.notNull())
    .addColumn("level", "text", (column) => column.notNull())
    .addColumn("caller", "text", (column) => column.notNull())
    .addColumn("flow", "text")
    .addColumn("flow_level", "text")
    .addColumn("flow_run", "text")
    .addColumn("flow_step", "integer")
    .addColumn("repo", "text")
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("session_id", "text", (column) => column.notNull())
    .addColumn("conversation_id", "text")
    .addColumn("model", "text")
    .addColumn("effort", "text")
    .addColumn("created_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("skill_use_pkey", ["org_id", "id"])
    .execute();
}
