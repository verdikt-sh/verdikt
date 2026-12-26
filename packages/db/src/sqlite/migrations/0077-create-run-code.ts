import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("run_branch")
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("run_key", "text", (column) => column.notNull())
    .addColumn("branch", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("run_branch_pk", ["task_id", "run_key"])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("code_switch")
    .addColumn("task_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("run_id", "text")
    .addColumn("state", "text", (column) => column.notNull())
    .addColumn("from_branch", "text")
    .addColumn("to_branch", "text", (column) => column.notNull())
    .addColumn("created", "integer", (column) => column.notNull())
    .addColumn("now_commit", "text", (column) => column.notNull())
    .addColumn("target_commit", "text", (column) => column.notNull())
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}
