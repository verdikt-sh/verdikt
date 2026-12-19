import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way; the CHECKs list the states and the statuses as literals, which every SQLite reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("session_shared_conversation")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("conversation_id", "text", (column) => column.notNull())
    .addColumn("title", "text", (column) => column.notNull())
    .addColumn("prompt", "text", (column) => column.notNull())
    .addColumn("state", "text", (column) =>
      column.notNull().check(sql`state in ('on', 'off')`),
    )
    .addColumn("started", "integer", (column) => column.notNull())
    .addColumn("model", "text", (column) => column.notNull())
    .addColumn("effort", "text", (column) => column.notNull())
    .addColumn("permission_mode", "text", (column) => column.notNull())
    .addColumn("fast_mode", "integer", (column) => column.notNull())
    .addColumn("last_active_at", "text", (column) => column.notNull())
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .addColumn("status", "text", (column) =>
      column
        .notNull()
        .defaultTo("idle")
        .check(
          sql`status in ('idle', 'working', 'unread', 'needs-input', 'failed')`,
        ),
    )
    .addColumn("conversation_file", "text")
    .addColumn("marked_unread", "integer", (column) =>
      column.notNull().defaultTo(0),
    )
    .addColumn("archived_at", "text")
    .addColumn("pending_prompt", "text")
    .addColumn("step_instruction", "text")
    .addColumn("step_index", "integer")
    .addColumn("resumed_conversation_id", "text")
    .modifyEnd(sql`strict`)
    .execute();
}
