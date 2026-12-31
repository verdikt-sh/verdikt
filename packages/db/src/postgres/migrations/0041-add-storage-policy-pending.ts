import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("storage_policy")
    .addColumn("after_archive_days", "integer")
    .addColumn("when_full", "text", (column) =>
      column.notNull().defaultTo("delete"),
    )
    .addColumn("pending_json", "text")
    .addColumn("pending_at", "timestamptz")
    .addColumn("pending_by", "text")
    .execute();
  await db.schema
    .alterTable("storage_snapshot")
    .addColumn("held_bytes", "bigint")
    .execute();
  await db.schema
    .createTable("storage_limit")
    .addColumn("org_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("max_bytes", "bigint")
    .addColumn("revision", "integer", (column) => column.notNull())
    .addColumn("updated_at", "timestamptz", (column) => column.notNull())
    .addColumn("updated_by", "text", (column) => column.notNull())
    .addColumn("pending_max_bytes", "bigint")
    .addColumn("pending_at", "timestamptz")
    .execute();
  await db.schema
    .createTable("storage_hold")
    .addColumn("org_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("mark", "bigint", (column) => column.notNull())
    .addColumn("held_since", "timestamptz")
    .addColumn("held_until", "timestamptz")
    .execute();
}
