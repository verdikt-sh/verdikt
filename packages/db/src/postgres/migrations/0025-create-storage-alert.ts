import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("storage_alert")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("subject", "text", (column) => column.notNull())
    .addColumn("since", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("storage_alert_pkey", ["org_id", "subject"])
    .execute();
  await db.schema
    .alterTable("sync_counter")
    .addColumn("storage_seq", "bigint")
    .execute();
}
