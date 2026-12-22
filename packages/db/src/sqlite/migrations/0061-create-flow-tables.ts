import { SyncedTableColumns } from "@repo/db/synced-table/synced-table";
import { type Kysely, sql } from "kysely";

export const acknowledged = {
  destructive:
    "the rename keeps every row of the old `flow_run` under `flow_run_chain`, which 0062 copies into the new tables and only 0063 drops.",
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way; the CHECKs list the statuses, the event types and the script endings as literals, which every SQLite reads the same way.",
};

const STATUSES = sql`('running', 'suspended', 'waiting', 'failed', 'success', 'canceled', 'interrupted')`;

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.alterTable("flow_run").renameTo("flow_run_chain").execute();
  await createFlowRun(db);
  await createFlowRunStep(db);
  await createFlowEvent(db);
  await createStepScriptRun(db);
  await createLaneWorktree(db);
  await createFlowDrafts(db);
  await createTaskActivity(db);
  await createSessionWithFlow(db);
  await db.schema
    .alterTable("worktree")
    .addColumn("kind", "text", (column) =>
      column.notNull().defaultTo("worktree"),
    )
    .execute();
}

async function createFlowRun(db: Kysely<any>): Promise<void> {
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
    .addColumn("paused_at", "text")
    .addColumn("kept_results", "text")
    .addColumn("run_key", "text")
    .addColumn("parent_run_id", "text", (column) =>
      column.references("flow_run.id").onDelete("cascade"),
    )
    .addColumn("parent_seq", "integer")
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("flow_run_task_key_unique")
    .on("flow_run")
    .columns(["task_id", "run_key"])
    .unique()
    .execute();
  await db.schema
    .createIndex("flow_run_parent_run_id_index")
    .on("flow_run")
    .column("parent_run_id")
    .execute();
  await db.schema
    .createIndex("flow_run_flow_name_index")
    .on("flow_run")
    .column("flow_name")
    .execute();
  await db.schema
    .createIndex("flow_run_status_index")
    .on("flow_run")
    .column("status")
    .execute();
}

async function createFlowRunStep(db: Kysely<any>): Promise<void> {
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
    .addColumn("answer_json", "text")
    .addColumn("notify_failed_at", "text")
    .addColumn("budget_reached_at", "text")
    .addColumn("failure", "text")
    .addColumn("start_commit", "text")
    .addColumn("merge_json", "text")
    .addColumn("rerun_at", "text")
    .addColumn("workflow_run_id", "text")
    .addPrimaryKeyConstraint("flow_run_step_primary_key", ["run_id", "seq"])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("flow_run_step_session_id_index")
    .on("flow_run_step")
    .column("session_id")
    .execute();
}

async function createFlowEvent(db: Kysely<any>): Promise<void> {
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
          sql`type in ('step-start', 'step-output', 'step-result', 'suspended', 'resumed', 'finish', 'budget-reached')`,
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

async function createStepScriptRun(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("step_script_run")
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
  await db.schema
    .createIndex("step_script_run_run_id_index")
    .on("step_script_run")
    .columns(["run_id", "seq"])
    .execute();
  await db.schema
    .createIndex("step_script_run_status_index")
    .on("step_script_run")
    .column("status")
    .execute();
}

async function createLaneWorktree(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("lane_worktree")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("run_id", "text", (column) =>
      column.notNull().references("flow_run.id"),
    )
    .addColumn("seq", "integer", (column) => column.notNull())
    .addColumn("name", "text", (column) => column.notNull())
    .addColumn("path", "text", (column) => column.notNull())
    .addColumn("status", "text", (column) =>
      column.notNull().check(sql`status in ('creating', 'ready', 'failed')`),
    )
    .addColumn("failure", "text")
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .addUniqueConstraint("lane_worktree_run_seq_unique", ["run_id", "seq"])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("lane_worktree_task_id_index")
    .on("lane_worktree")
    .column("task_id")
    .execute();
}

async function createFlowDrafts(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("new_flow")
    .addColumn("flow_id", "text", (column) => column.primaryKey())
    .addColumn("name", "text", (column) => column.notNull())
    .addColumn("path", "text", (column) => column.notNull())
    .addColumn("request", "text")
    .addColumn("task_id", "text", (column) => column.references("task.id"))
    .addColumn("session_id", "text")
    .addColumn("created_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("flow_change")
    .addColumn("flow_id", "text", (column) => column.primaryKey())
    .addColumn("task_id", "text", (column) =>
      column.notNull().references("task.id"),
    )
    .addColumn("session_id", "text", (column) => column.notNull())
    .addColumn("before", "text")
    .addColumn("created_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("new_flow_task_id_index")
    .on("new_flow")
    .column("task_id")
    .execute();
  await db.schema
    .createIndex("flow_change_task_id_index")
    .on("flow_change")
    .column("task_id")
    .execute();
}

async function createTaskActivity(db: Kysely<any>): Promise<void> {
  const synced = new SyncedTableColumns("sqlite");
  await synced
    .addTo(db.schema.createTable("task_activity"))
    .addColumn("flow_name", "text")
    .addColumn("personal", "integer", (column) => column.notNull())
    .addColumn("run_status", "text")
    .addColumn("step_name", "text")
    .addColumn("step_round", "integer", (column) => column.notNull())
    .addColumn("step_index", "integer", (column) => column.notNull())
    .addColumn("step_count", "integer", (column) => column.notNull())
    .addColumn("sessions", "integer", (column) => column.notNull())
    .addColumn("working", "integer", (column) => column.notNull())
    .addColumn("needs_input", "integer", (column) => column.notNull())
    .addColumn("failed", "integer", (column) => column.notNull())
    .execute();
  await synced.createSyncIndex(db.schema, "task_activity").execute();
  await db.schema
    .createTable("task_activity_outbox")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("revision", "integer", (column) => column.notNull())
    .addPrimaryKeyConstraint("task_activity_outbox_pkey", ["org_id", "task_id"])
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("task_activity_outbox_target")
    .addColumn("org_id", "text", (column) => column.primaryKey().notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("member_task_activity")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("owner", "text", (column) => column.notNull())
    .addColumn("flow_name", "text")
    .addColumn("personal", "integer", (column) => column.notNull())
    .addColumn("run_status", "text")
    .addColumn("step_name", "text")
    .addColumn("step_round", "integer", (column) => column.notNull())
    .addColumn("step_index", "integer", (column) => column.notNull())
    .addColumn("step_count", "integer", (column) => column.notNull())
    .addColumn("sessions", "integer", (column) => column.notNull())
    .addColumn("working", "integer", (column) => column.notNull())
    .addColumn("needs_input", "integer", (column) => column.notNull())
    .addColumn("failed", "integer", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("member_task_activity_org_index")
    .on("member_task_activity")
    .column("org_id")
    .execute();
}

async function createSessionWithFlow(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("session_with_flow")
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
    .addColumn("step_env_json", "text")
    .addColumn("lane_id", "text")
    .addColumn("agent", "text")
    .modifyEnd(sql`strict`)
    .execute();
}
