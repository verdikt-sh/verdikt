import { type Kysely, sql } from "kysely";

export const acknowledged = {
  destructive:
    "the rename keeps every row of the old `flow_run` under `flow_run_chain`, which 0062 copies into the new tables and only 0063 drops.",
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way; the CHECKs list the run statuses and the event types as literals, which every SQLite reads the same way.",
};

const STATUSES = sql`('running', 'suspended', 'waiting', 'failed', 'success', 'canceled', 'interrupted')`;

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.alterTable("flow_run").renameTo("flow_run_chain").execute();
  await db.schema
    .createTable("flow_run")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("flow_name", "text", (column) => column.notNull())
    .addColumn("flow_ref", "text", (column) => column.notNull())
    .addColumn("flow_source", "text")
    .addColumn("flow_snapshot", "text", (column) => column.notNull())
    .addColumn("status", "text", (column) =>
      column.notNull().check(sql`status in ${STATUSES}`),
    )
    .addColumn("started_at", "text", (column) => column.notNull())
    .addColumn("ended_at", "text")
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("flow_run_task_id_index")
    .on("flow_run")
    .column("task_id")
    .execute();
  await db.schema
    .createTable("flow_run_step")
    .addColumn("run_id", "text", (column) =>
      column.notNull().references("flow_run.id").onDelete("cascade"),
    )
    .addColumn("seq", "integer", (column) => column.notNull())
    .addColumn("step_id", "text", (column) => column.notNull())
    .addColumn("round", "integer", (column) => column.notNull())
    .addColumn("parent_seq", "integer")
    .addColumn("session_id", "text")
    .addColumn("input_json", "text")
    .addColumn("output_json", "text")
    .addColumn("status", "text", (column) =>
      column.notNull().check(sql`status in ${STATUSES}`),
    )
    .addColumn("started_at", "text", (column) => column.notNull())
    .addColumn("ended_at", "text")
    .addPrimaryKeyConstraint("flow_run_step_primary_key", ["run_id", "seq"])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("flow_run_step_session_id_index")
    .on("flow_run_step")
    .column("session_id")
    .execute();
  await db.schema
    .createTable("flow_event")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("run_id", "text", (column) =>
      column.notNull().references("flow_run.id").onDelete("cascade"),
    )
    .addColumn("seq", "integer")
    .addColumn("type", "text", (column) =>
      column
        .notNull()
        .check(
          sql`type in ('step-start', 'step-output', 'step-result', 'suspended', 'resumed', 'finish')`,
        ),
    )
    .addColumn("payload_json", "text", (column) => column.notNull())
    .addColumn("created_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("flow_event_run_id_index")
    .on("flow_event")
    .columns(["run_id", "id"])
    .execute();
}
