import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("cost_place")
    .addColumn("id", "integer", (column) => column.primaryKey())
    .addColumn("key", "text", (column) => column.notNull().unique())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("session_id", "text", (column) => column.notNull())
    .addColumn("run_id", "text")
    .addColumn("step_seq", "integer")
    .addColumn("attempt", "integer")
    .addColumn("flow", "text")
    .addColumn("flow_personal", "integer", (column) => column.notNull())
    .addColumn("step", "text")
    .addColumn("skill", "text")
    .addColumn("skill_personal", "integer", (column) => column.notNull())
    .addColumn("agent", "text", (column) => column.notNull())
    .addColumn("model", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("cost_place_member_idx")
    .on("cost_place")
    .columns(["org_id", "member_id"])
    .execute();
  await db.schema
    .createIndex("cost_place_task_idx")
    .on("cost_place")
    .column("task_id")
    .execute();
  await db.schema
    .createTable("cost_entry")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("place_id", "integer", (column) => column.notNull())
    .addColumn("session_id", "text", (column) => column.notNull())
    .addColumn("slot_at", "text", (column) => column.notNull())
    .addColumn("at", "text", (column) => column.notNull())
    .addColumn("input_tokens", "integer", (column) => column.notNull())
    .addColumn("cache_read_tokens", "integer", (column) => column.notNull())
    .addColumn("cache_write_short_tokens", "integer", (column) =>
      column.notNull(),
    )
    .addColumn("cache_write_long_tokens", "integer", (column) =>
      column.notNull(),
    )
    .addColumn("output_tokens", "integer", (column) => column.notNull())
    .addColumn("web_searches", "integer", (column) => column.notNull())
    .addColumn("prompt_tokens", "integer", (column) => column.notNull())
    .addColumn("speed", "text", (column) => column.notNull())
    .addColumn("region", "text")
    .addColumn("subagent", "text")
    .addColumn("usd_nanos", "integer")
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("cost_entry_session_idx")
    .on("cost_entry")
    .columns(["session_id", "at"])
    .execute();
  await db.schema
    .createIndex("cost_entry_slot_idx")
    .on("cost_entry")
    .columns(["place_id", "slot_at"])
    .execute();
  await db.schema
    .createTable("cost_slot")
    .addColumn("place_id", "integer", (column) => column.notNull())
    .addColumn("slot_at", "text", (column) => column.notNull())
    .addColumn("input_tokens", "integer", (column) => column.notNull())
    .addColumn("cache_read_tokens", "integer", (column) => column.notNull())
    .addColumn("cache_write_short_tokens", "integer", (column) =>
      column.notNull(),
    )
    .addColumn("cache_write_long_tokens", "integer", (column) =>
      column.notNull(),
    )
    .addColumn("output_tokens", "integer", (column) => column.notNull())
    .addColumn("web_searches", "integer", (column) => column.notNull())
    .addColumn("replies", "integer", (column) => column.notNull())
    .addColumn("usd_nanos", "integer", (column) => column.notNull())
    .addColumn("unpriced_replies", "integer", (column) => column.notNull())
    .addPrimaryKeyConstraint("cost_slot_pk", ["place_id", "slot_at"])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("cost_slot_time_idx")
    .on("cost_slot")
    .columns([
      "slot_at",
      "place_id",
      "usd_nanos",
      "unpriced_replies",
      "replies",
      "input_tokens",
      "cache_read_tokens",
      "cache_write_short_tokens",
      "cache_write_long_tokens",
      "output_tokens",
      "web_searches",
    ])
    .execute();
  await db.schema
    .createTable("cost_cursor")
    .addColumn("conversation_file", "text", (column) =>
      column.primaryKey().notNull(),
    )
    .addColumn("cursor_json", "text", (column) => column.notNull())
    .addColumn("read_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("cost_space")
    .addColumn("org_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("counted_since", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("session_conversation_idx")
    .on("session")
    .column("conversation_id")
    .execute();
}
