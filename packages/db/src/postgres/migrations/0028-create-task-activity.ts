import { SyncedTableColumns } from "@repo/db/synced-table/synced-table";
import type { Kysely } from "kysely";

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
    .addForeignKeyConstraint("task_activity_task_fk", ["id"], "task", ["id"])
    .execute();
  await synced.createSyncIndex(db.schema, "task_activity").execute();
  await db.schema
    .createIndex("task_activity_sync_seq_index")
    .on("task_activity")
    .columns(["org_id", "sync_seq"])
    .execute();
}
