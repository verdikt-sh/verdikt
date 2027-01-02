import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("automation")
    .addColumn("trigger", "text")
    .execute();
  await db.schema
    .alterTable("automation_occurrence")
    .addColumn("event_id", "text")
    .execute();
  await db.schema
    .createIndex("automation_occurrence_event_id_index")
    .on("automation_occurrence")
    .column("event_id")
    .unique()
    .execute();
  await db.schema
    .createTable("trigger_reading")
    .addColumn("automation_id", "text", (column) =>
      column.primaryKey().notNull(),
    )
    .addColumn("first_read_at", "text")
    .addColumn("since", "text")
    .addColumn("looked_at", "text", (column) => column.notNull())
    .addColumn("next_look_at", "text")
    .addColumn("failure", "text")
    .addColumn("failing_since", "text")
    .addColumn("problem", "text")
    .addColumn("told_at", "text")
    .addColumn("tries", "integer", (column) => column.notNull())
    .addColumn("stop", "text")
    .addColumn("stopped_at", "text")
    .addColumn("resumed_at", "text")
    .addColumn("key_owner", "text")
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("trigger_event")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("automation_id", "text", (column) => column.notNull())
    .addColumn("event_key", "text", (column) => column.notNull())
    .addColumn("title", "text", (column) => column.notNull())
    .addColumn("at", "text", (column) => column.notNull())
    .addColumn("by_id", "text")
    .addColumn("by_name", "text")
    .addColumn("fields", "text", (column) => column.notNull())
    .addColumn("state", "text", (column) => column.notNull())
    .addColumn("found_at", "text", (column) => column.notNull())
    .addColumn("last_seen_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("trigger_event_automation_id_event_key_index")
    .on("trigger_event")
    .columns(["automation_id", "event_key"])
    .unique()
    .execute();
}
