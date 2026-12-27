import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("agent_account")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("provider", "text", (column) => column.notNull())
    .addColumn("email", "text")
    .addColumn("plan", "text")
    .addColumn("added_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("space_account")
    .addColumn("space_id", "text", (column) => column.notNull())
    .addColumn("provider", "text", (column) => column.notNull())
    .addColumn("account_id", "text")
    .addPrimaryKeyConstraint("space_account_pk", ["space_id", "provider"])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("session_account_choice")
    .addColumn("session_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("space_id", "text", (column) => column.notNull())
    .addColumn("account_id", "text", (column) => column.notNull())
    .addColumn("state", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}
