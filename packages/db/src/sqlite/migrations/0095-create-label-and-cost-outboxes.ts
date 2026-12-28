import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("label_outbox_target")
    .addColumn("org_id", "text", (column) => column.primaryKey().notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("task_label_outbox")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("key", "text", (column) => column.notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("revision", "integer", (column) => column.notNull())
    .addColumn("changed_at", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("task_label_outbox_pkey", [
      "org_id",
      "task_id",
      "key",
    ])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("known_label_name_outbox")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("name_id", "text", (column) => column.notNull())
    .addColumn("revision", "integer", (column) => column.notNull())
    .addPrimaryKeyConstraint("known_label_name_outbox_pkey", [
      "org_id",
      "name_id",
    ])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .alterTable("cost_place")
    .addColumn("received", "integer", (column) => column.notNull().defaultTo(0))
    .execute();
  await db.schema
    .createIndex("cost_place_session_idx")
    .on("cost_place")
    .column("session_id")
    .execute();
  await db.schema
    .alterTable("cost_gap")
    .addColumn("received", "integer", (column) => column.notNull().defaultTo(0))
    .execute();
  await db.schema
    .alterTable("cost_slot")
    .addColumn("queued", "integer", (column) => column.notNull().defaultTo(0))
    .execute();
  await db.schema
    .createTable("cost_exchange")
    .addColumn("org_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("who", "text", (column) => column.notNull())
    .addColumn("cursor", "integer", (column) => column.notNull())
    .addColumn("received_since", "text")
    .addColumn("opened_at", "text", (column) => column.notNull())
    .addColumn("pulled_at", "text")
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("cost_slot_outbox")
    .addColumn("place_id", "integer", (column) => column.notNull())
    .addColumn("slot_at", "text", (column) => column.notNull())
    .addColumn("revision", "integer", (column) => column.notNull())
    .addPrimaryKeyConstraint("cost_slot_outbox_pkey", ["place_id", "slot_at"])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("cost_forget_outbox")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("revision", "integer", (column) => column.notNull())
    .addPrimaryKeyConstraint("cost_forget_outbox_pkey", ["org_id", "task_id"])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("cost_session")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("session_id", "text", (column) => column.notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("title", "text")
    .addPrimaryKeyConstraint("cost_session_pkey", [
      "org_id",
      "session_id",
      "member_id",
    ])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("cost_session_id_idx")
    .on("cost_session")
    .column("session_id")
    .execute();
  await db.schema
    .createTable("cost_session_sent")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("session_id", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("agent", "text", (column) => column.notNull())
    .addColumn("digest", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("cost_session_sent_pkey", ["org_id", "session_id"])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("shared_task_name")
    .addColumn("task_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("title", "text", (column) => column.notNull())
    .addColumn("repo_name", "text")
    .modifyEnd(sql`strict`)
    .execute();
}
