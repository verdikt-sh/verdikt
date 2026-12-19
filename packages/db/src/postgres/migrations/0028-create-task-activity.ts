import { SyncedTableColumns } from "@repo/db/synced-table/synced-table";
import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "the table is new and empty, and the builder has no check expression, so the SQL only states which run statuses exist",
};

export async function up(db: Kysely<any>): Promise<void> {
  const synced = new SyncedTableColumns("postgres");
  await synced
    .addTo(db.schema.createTable("task_activity"))
    .addColumn("flow_name", "text")
    .addColumn("personal", "boolean", (column) => column.notNull())
    .addColumn("run_status", "text")
    .addColumn("step_name", "text")
    .addColumn("step_round", "integer", (column) => column.notNull())
    .addColumn("step_index", "integer", (column) => column.notNull())
    .addColumn("step_count", "integer", (column) => column.notNull())
    .addColumn("sessions", "integer", (column) => column.notNull())
    .addColumn("working", "integer", (column) => column.notNull())
    .addColumn("needs_input", "integer", (column) => column.notNull())
    .addColumn("failed", "integer", (column) => column.notNull())
    .addColumn("sync_seq", "bigint", (column) => column.notNull().defaultTo(0))
    .addCheckConstraint(
      "task_activity_run_status_check",
      sql`run_status in ('running', 'suspended', 'waiting', 'failed', 'success', 'canceled', 'interrupted')`,
    )
    .execute();
  await synced.createSyncIndex(db.schema, "task_activity").execute();
  await db.schema
    .createIndex("task_activity_sync_seq_index")
    .on("task_activity")
    .columns(["org_id", "sync_seq"])
    .execute();
}
