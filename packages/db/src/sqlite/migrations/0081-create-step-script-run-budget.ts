import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way; the CHECKs list the statuses and the endings as literals, which every SQLite reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("step_script_run_budget")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("run_id", "text", (column) =>
      column.notNull().references("flow_run.id").onDelete("cascade"),
    )
    .addColumn("seq", "integer", (column) => column.notNull())
    .addColumn("round", "integer", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("script", "text", (column) => column.notNull())
    .addColumn("status", "text", (column) =>
      column.notNull().check(sql`status in ('running', 'success', 'failed')`),
    )
    .addColumn("ending", "text", (column) =>
      column.check(
        sql`ending in ('code', 'signal', 'timeout', 'changed', 'untrusted', 'worktree-failed', 'interrupted', 'stopped', 'budget')`,
      ),
    )
    .addColumn("exit_code", "integer")
    .addColumn("signal", "text")
    .addColumn("path_seen", "text")
    .addColumn("missing_command", "text")
    .addColumn("log", "text", (column) => column.notNull())
    .addColumn("diff", "text")
    .addColumn("started_at", "text", (column) => column.notNull())
    .addColumn("ended_at", "text")
    .modifyEnd(sql`strict`)
    .execute();
}
