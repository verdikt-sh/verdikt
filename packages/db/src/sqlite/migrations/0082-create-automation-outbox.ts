import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("automation")
    .addColumn("device_id", "text")
    .execute();
  await db.schema
    .alterTable("automation")
    .addColumn("take_overs", "integer", (column) =>
      column.notNull().defaultTo(0),
    )
    .execute();
  await db.schema
    .createTable("automation_outbox")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("automation_id", "text", (column) => column.notNull())
    .addColumn("revision", "integer", (column) => column.notNull())
    .addPrimaryKeyConstraint("automation_outbox_pkey", [
      "org_id",
      "automation_id",
    ])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("automation_outbox_target")
    .addColumn("org_id", "text", (column) => column.primaryKey().notNull())
    .modifyEnd(sql`strict`)
    .execute();
}
