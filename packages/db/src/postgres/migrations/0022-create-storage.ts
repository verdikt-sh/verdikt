import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("storage_policy")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("kind", "text", (column) => column.notNull())
    .addColumn("keep", "boolean", (column) => column.notNull())
    .addColumn("max_age_days", "integer")
    .addColumn("max_bytes", "bigint")
    .addColumn("revision", "integer", (column) => column.notNull())
    .addColumn("updated_at", "timestamptz", (column) => column.notNull())
    .addColumn("updated_by", "text")
    .addPrimaryKeyConstraint("storage_policy_pkey", ["org_id", "kind"])
    .execute();
  await db.schema
    .createTable("storage_snapshot")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("day", "text", (column) => column.notNull())
    .addColumn("kind", "text", (column) => column.notNull())
    .addColumn("bytes", "bigint", (column) => column.notNull())
    .addColumn("count", "integer", (column) => column.notNull())
    .addPrimaryKeyConstraint("storage_snapshot_pkey", ["org_id", "day", "kind"])
    .execute();
}
