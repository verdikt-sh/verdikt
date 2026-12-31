import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("send_rule")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("kind", "text", (column) => column.notNull())
    .addColumn("rule", "text", (column) => column.notNull())
    .addColumn("revision", "integer", (column) => column.notNull())
    .addColumn("updated_at", "timestamptz", (column) => column.notNull())
    .addColumn("updated_by", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("send_rule_pkey", ["org_id", "kind"])
    .execute();
  await db.schema
    .createTable("send_report")
    .addColumn("device_id", "text", (column) => column.notNull())
    .addColumn("kind", "text", (column) => column.notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("sends", "boolean", (column) => column.notNull())
    .addColumn("reported_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("send_report_pkey", ["device_id", "kind"])
    .execute();
}
