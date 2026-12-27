import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("automation")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("owner", "text", (column) => column.notNull())
    .addColumn("name", "text", (column) => column.notNull())
    .addColumn("flow_level", "text", (column) => column.notNull())
    .addColumn("flow_name", "text", (column) => column.notNull())
    .addColumn("repo_id", "text")
    .addColumn("repo_name", "text", (column) => column.notNull())
    .addColumn("repo_remote", "text")
    .addColumn("launch_text", "text")
    .addColumn("inputs", "text", (column) => column.notNull())
    .addColumn("cron", "text", (column) => column.notNull())
    .addColumn("enabled", "integer", (column) => column.notNull())
    .addColumn("checked_until", "text", (column) => column.notNull())
    .addColumn("paused_reason", "text")
    .addColumn("paused_inputs", "text")
    .addColumn("paused_problem", "text")
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .addColumn("deleted_at", "text")
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("automation_occurrence")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("automation_id", "text", (column) => column.notNull())
    .addColumn("automation_name", "text", (column) => column.notNull())
    .addColumn("trigger", "text", (column) => column.notNull())
    .addColumn("scheduled_for", "text")
    .addColumn("named_at", "text", (column) => column.notNull())
    .addColumn("state", "text", (column) => column.notNull())
    .addColumn("reason", "text")
    .addColumn("late_reason", "text")
    .addColumn("missed_count", "integer")
    .addColumn("missed_to", "text")
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("approved", "integer", (column) => column.notNull())
    .addColumn("hold", "text")
    .addColumn("started_at", "text")
    .addColumn("result", "text")
    .addColumn("ended_at", "text")
    .addColumn("failed_step", "integer")
    .addColumn("failed_step_name", "text")
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("automation_repo_id_index")
    .on("automation")
    .column("repo_id")
    .execute();
  await db.schema
    .createIndex("automation_occurrence_scheduled_index")
    .on("automation_occurrence")
    .columns(["automation_id", "scheduled_for"])
    .unique()
    .execute();
  await db.schema
    .createIndex("automation_occurrence_named_index")
    .on("automation_occurrence")
    .columns(["automation_id", "named_at desc", "id"])
    .execute();
  await db.schema
    .createIndex("automation_occurrence_state_index")
    .on("automation_occurrence")
    .columns(["state", "result"])
    .execute();
  await db.schema
    .createIndex("automation_occurrence_task_id_index")
    .on("automation_occurrence")
    .column("task_id")
    .unique()
    .execute();
}
