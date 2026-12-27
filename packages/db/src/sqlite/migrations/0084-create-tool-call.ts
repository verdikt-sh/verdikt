import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("tool_call")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("root", "text", (column) => column.notNull())
    .addColumn("tool", "text", (column) => column.notNull())
    .addColumn("fingerprint", "text", (column) => column.notNull())
    .addColumn("caller", "text", (column) => column.notNull())
    .addColumn("task_id", "text")
    .addColumn("session_id", "text")
    .addColumn("run_id", "text")
    .addColumn("step_seq", "integer")
    .addColumn("arguments", "text", (column) => column.notNull())
    .addColumn("status", "text", (column) => column.notNull())
    .addColumn("ending", "text")
    .addColumn("exit_code", "integer")
    .addColumn("failure", "text")
    .addColumn("result", "text")
    .addColumn("log", "text", (column) => column.notNull())
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("started_at", "text")
    .addColumn("ended_at", "text")
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("tool_call_by_tool")
    .on("tool_call")
    .columns(["root", "tool", "created_at"])
    .execute();
  await db.schema
    .createIndex("tool_call_by_task")
    .on("tool_call")
    .columns(["task_id", "created_at"])
    .execute();
}
