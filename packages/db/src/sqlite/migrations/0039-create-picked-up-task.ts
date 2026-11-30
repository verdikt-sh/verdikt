import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
  destructive:
    "`shared_folder` only linked my tasks to member tasks for the shared folder of ADR-0108, which ADR-0133 removes: nothing reads the table any more, and a picked up task rewrites its locked copies from the server.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable("shared_folder").ifExists().execute();
  await db.schema
    .createTable("picked_up_task")
    .addColumn("task_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("member_name", "text", (column) => column.notNull())
    .addColumn("title", "text", (column) => column.notNull())
    .addColumn("repo_name", "text", (column) => column.notNull())
    .addColumn("created_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}
