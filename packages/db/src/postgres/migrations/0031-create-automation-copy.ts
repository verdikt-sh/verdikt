import { SyncedTableColumns } from "@repo/db/synced-table/synced-table";
import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "the check compares one column with a fixed value, which every Postgres reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  const synced = new SyncedTableColumns("postgres");
  await synced
    .addTo(db.schema.createTable("automation_copy"))
    .addColumn("name", "text", (column) => column.notNull())
    .addColumn("flow_level", "text", (column) => column.notNull())
    .addColumn("flow_name", "text", (column) => column.notNull())
    .addColumn("repo_name", "text", (column) => column.notNull())
    .addColumn("repo_remote", "text")
    .addColumn("launch_text", "text")
    .addColumn("inputs", "text", (column) => column.notNull())
    .addColumn("cron", "text", (column) => column.notNull())
    .addColumn("enabled", "boolean", (column) => column.notNull())
    .addColumn("device_id", "text", (column) => column.notNull())
    .addColumn("take_overs", "integer", (column) => column.notNull())
    .addColumn("sync_seq", "bigint", (column) => column.notNull().defaultTo(0))
    .addCheckConstraint(
      "automation_copy_private_check",
      sql`visibility = 'private'`,
    )
    .execute();
  await synced.createSyncIndex(db.schema, "automation_copy").execute();
  await db.schema
    .createIndex("automation_copy_sync_seq_index")
    .on("automation_copy")
    .columns(["org_id", "sync_seq"])
    .execute();
}
