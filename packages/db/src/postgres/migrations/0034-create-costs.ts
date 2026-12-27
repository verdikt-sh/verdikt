import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("member_cost_slot")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("id", "text", (column) => column.notNull())
    .addColumn("slot_at", "timestamptz", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("session_id", "text", (column) => column.notNull())
    .addColumn("run_id", "text")
    .addColumn("step_seq", "integer")
    .addColumn("attempt", "integer")
    .addColumn("flow", "text")
    .addColumn("flow_personal", "boolean", (column) => column.notNull())
    .addColumn("step", "text")
    .addColumn("skill", "text")
    .addColumn("skill_personal", "boolean", (column) => column.notNull())
    .addColumn("agent", "text", (column) => column.notNull())
    .addColumn("model", "text", (column) => column.notNull())
    .addColumn("input_tokens", "bigint", (column) => column.notNull())
    .addColumn("cache_read_tokens", "bigint", (column) => column.notNull())
    .addColumn("cache_write_short_tokens", "bigint", (column) =>
      column.notNull(),
    )
    .addColumn("cache_write_long_tokens", "bigint", (column) =>
      column.notNull(),
    )
    .addColumn("output_tokens", "bigint", (column) => column.notNull())
    .addColumn("web_searches", "integer", (column) => column.notNull())
    .addColumn("replies", "integer", (column) => column.notNull())
    .addColumn("usd_nanos", "bigint", (column) => column.notNull())
    .addColumn("unpriced_replies", "integer", (column) => column.notNull())
    .addColumn("sync_seq", "bigint", (column) => column.notNull())
    .addColumn("received_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("member_cost_slot_pkey", [
      "org_id",
      "member_id",
      "id",
    ])
    .execute();
  await db.schema
    .createIndex("member_cost_slot_org_id_sync_seq_index")
    .on("member_cost_slot")
    .columns(["org_id", "sync_seq"])
    .execute();
  await db.schema
    .createIndex("member_cost_slot_org_id_member_id_sync_seq_index")
    .on("member_cost_slot")
    .columns(["org_id", "member_id", "sync_seq"])
    .execute();
  await db.schema
    .createIndex("member_cost_slot_org_id_member_id_task_id_index")
    .on("member_cost_slot")
    .columns(["org_id", "member_id", "task_id"])
    .execute();
  await db.schema
    .createTable("member_cost_session")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("session_id", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("agent", "text", (column) => column.notNull())
    .addColumn("title", "text")
    .addColumn("gaps_json", "text", (column) => column.notNull())
    .addColumn("sync_seq", "bigint", (column) => column.notNull())
    .addColumn("received_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("member_cost_session_pkey", [
      "org_id",
      "member_id",
      "session_id",
    ])
    .execute();
  await db.schema
    .createIndex("member_cost_session_org_id_sync_seq_index")
    .on("member_cost_session")
    .columns(["org_id", "sync_seq"])
    .execute();
  await db.schema
    .createTable("member_cost_forgotten")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("sync_seq", "bigint", (column) => column.notNull())
    .addColumn("forgotten_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("member_cost_forgotten_pkey", [
      "org_id",
      "member_id",
      "task_id",
    ])
    .execute();
  await db.schema
    .createIndex("member_cost_forgotten_org_id_sync_seq_index")
    .on("member_cost_forgotten")
    .columns(["org_id", "sync_seq"])
    .execute();
}
