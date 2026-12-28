import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("sync_epoch")
    .addColumn("id", "text", (column) => column.notNull().unique())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("ordinal", "integer", (column) => column.notNull())
    .addColumn("started_seq", "bigint", (column) => column.notNull())
    .addColumn("started_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("sync_epoch_pkey", ["org_id", "ordinal"])
    .execute();
}
