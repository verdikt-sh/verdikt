import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("cost_gap")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("session_id", "text", (column) => column.notNull())
    .addColumn("conversation_id", "text", (column) => column.notNull())
    .addColumn("conversation_file", "text")
    .addColumn("agent", "text", (column) => column.notNull())
    .addColumn("agent_version", "text")
    .addColumn("reason", "text", (column) => column.notNull())
    .addColumn("missing", "text", (column) => column.notNull())
    .addColumn("from_at", "text", (column) => column.notNull())
    .addColumn("to_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("cost_gap_org_idx")
    .on("cost_gap")
    .columns(["org_id", "from_at"])
    .execute();
  await db.schema
    .createIndex("cost_gap_session_idx")
    .on("cost_gap")
    .column("session_id")
    .execute();
  await db.schema
    .createTable("cost_left_conversation")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("session_id", "text", (column) => column.notNull())
    .addColumn("conversation_id", "text", (column) => column.notNull())
    .addColumn("conversation_file", "text", (column) => column.notNull())
    .addColumn("left_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .alterTable("cost_cursor")
    .addColumn("settled", "integer", (column) => column.notNull().defaultTo(0))
    .execute();
  await db.schema
    .createIndex("session_event_conversation_idx")
    .on("session_event")
    .columns(["session_id", "conversation_id", "event", "id"])
    .execute();
  await db.schema
    .createIndex("cost_entry_unpriced_idx")
    .on("cost_entry")
    .column("id")
    .where(sql.ref("usd_nanos"), "is", null)
    .execute();
}
