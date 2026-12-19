import { SyncedTableColumns } from "@repo/db/synced-table/synced-table";
import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  const synced = new SyncedTableColumns("sqlite");
  await synced
    .addTo(db.schema.createTable("task_activity"))
    .addColumn("flow_name", "text")
    .addColumn("personal", "integer", (column) => column.notNull())
    .addColumn("run_status", "text")
    .addColumn("step_name", "text")
    .addColumn("step_round", "integer", (column) => column.notNull())
    .addColumn("step_index", "integer", (column) => column.notNull())
    .addColumn("step_count", "integer", (column) => column.notNull())
    .addColumn("sessions", "integer", (column) => column.notNull())
    .addColumn("working", "integer", (column) => column.notNull())
    .addColumn("needs_input", "integer", (column) => column.notNull())
    .addColumn("failed", "integer", (column) => column.notNull())
    .execute();
  await synced.createSyncIndex(db.schema, "task_activity").execute();
  await db.schema
    .createTable("task_activity_outbox")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("revision", "integer", (column) => column.notNull())
    .addPrimaryKeyConstraint("task_activity_outbox_pkey", ["org_id", "task_id"])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("task_activity_outbox_target")
    .addColumn("org_id", "text", (column) => column.primaryKey().notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("member_task_activity")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("owner", "text", (column) => column.notNull())
    .addColumn("flow_name", "text")
    .addColumn("personal", "integer", (column) => column.notNull())
    .addColumn("run_status", "text")
    .addColumn("step_name", "text")
    .addColumn("step_round", "integer", (column) => column.notNull())
    .addColumn("step_index", "integer", (column) => column.notNull())
    .addColumn("step_count", "integer", (column) => column.notNull())
    .addColumn("sessions", "integer", (column) => column.notNull())
    .addColumn("working", "integer", (column) => column.notNull())
    .addColumn("needs_input", "integer", (column) => column.notNull())
    .addColumn("failed", "integer", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("member_task_activity_org_index")
    .on("member_task_activity")
    .column("org_id")
    .execute();
}
