import { SyncedTableColumns } from "@repo/db/synced-table/synced-table";
import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("member_task_label")
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("key", "text", (column) => column.notNull())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("value", "text")
    .addColumn("origin_kind", "text", (column) => column.notNull())
    .addColumn("origin_name", "text")
    .addColumn("set_by", "text", (column) => column.notNull())
    .addColumn("set_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("member_task_label_pkey", ["task_id", "key"])
    .addForeignKeyConstraint("member_task_label_task_fk", ["task_id"], "task", [
      "id",
    ])
    .execute();
  const synced = new SyncedTableColumns("postgres");
  await synced
    .addTo(db.schema.createTable("label_name"))
    .addColumn("key", "text", (column) => column.notNull())
    .addColumn("value", "text")
    .addColumn("to_key", "text")
    .addColumn("to_value", "text")
    .addColumn("hidden_before", "timestamptz")
    .addColumn("sync_seq", "bigint", (column) => column.notNull().defaultTo(0))
    .execute();
  await synced.createSyncIndex(db.schema, "label_name").execute();
  await db.schema
    .createIndex("label_name_sync_seq_index")
    .on("label_name")
    .columns(["org_id", "sync_seq"])
    .execute();
}
