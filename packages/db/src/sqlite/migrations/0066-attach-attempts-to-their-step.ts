import { type Kysely, sql } from "kysely";

export const acknowledged = {
  destructive:
    "each table is first copied whole into its new form, in the same transaction, and the runner kept a VACUUM INTO copy of the database before migrating (ADR-0002); what goes is a copy of what stays elsewhere (the task and the round of a script run, the creation date of a flow run), the script runs of a step taken back, which nothing could show any more, and `flow_event`, which no code ever read, once it has said how the attempt before the last Retry ended (ADR-0247).",
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way; the CHECKs list the statuses, the levels and the script endings as literals, and the JSON functions that split `flow_ref` are built into every SQLite since 3.38.",
};

const STATUSES = sql`('running', 'suspended', 'waiting', 'failed', 'success', 'canceled', 'interrupted')`;

export async function up(db: Kysely<any>): Promise<void> {
  await createRuns(db);
  await createSteps(db);
  await createAttempts(db);
  await createScriptRuns(db);
  await createLanes(db);
  for (const table of [
    "step_script_run",
    "lane_worktree",
    "flow_event",
    "flow_run_step",
    "flow_run",
  ]) {
    await db.schema.dropTable(table).execute();
  }
  for (const table of [
    "flow_run",
    "flow_run_step",
    "step_script_run",
    "lane_worktree",
  ]) {
    await db.schema.alterTable(`${table}_next`).renameTo(table).execute();
  }
  await createIndexes(db);
}

async function createRuns(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("flow_run_next")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("run_key", "text")
    .addColumn("parent_run_id", "text", (column) =>
      column.references("flow_run_next.id").onDelete("cascade"),
    )
    .addColumn("parent_seq", "integer")
    .addColumn("flow_name", "text", (column) => column.notNull())
    .addColumn("flow_level", "text", (column) =>
      column
        .notNull()
        .check(sql`flow_level in ('project', 'personal', 'organisation')`),
    )
    .addColumn("flow_repo_path", "text")
    .addColumn("flow_source", "text")
    .addColumn("flow_snapshot", "text", (column) => column.notNull())
    .addColumn("status", "text", (column) =>
      column.notNull().check(sql`status in ${STATUSES}`),
    )
    .addColumn("kept_results", "text")
    .addColumn("started_at", "text", (column) => column.notNull())
    .addColumn("paused_at", "text")
    .addColumn("ended_at", "text")
    .addColumn("updated_at", "text", (column) => column.notNull())
    .addColumn("version", "integer", (column) => column.notNull().defaultTo(1))
    .modifyEnd(sql`strict`)
    .execute();
  await sql`
    insert into flow_run_next (
      id, task_id, run_key, parent_run_id, parent_seq, flow_name, flow_level,
      flow_repo_path, flow_source, flow_snapshot, status, kept_results,
      started_at, paused_at, ended_at, updated_at, version
    )
    select
      id, task_id, run_key, parent_run_id, parent_seq,
      coalesce(json_extract(ref, '$.value.name'), flow_name),
      case
        when json_extract(ref, '$.value.level')
          in ('project', 'personal', 'organisation')
        then json_extract(ref, '$.value.level')
        else 'project'
      end,
      json_extract(ref, '$.value.repoPath'),
      flow_source, flow_snapshot, status, kept_results,
      started_at, paused_at, ended_at, updated_at, version
    from (
      select
        *, case when json_valid(flow_ref) then flow_ref else '{}' end as ref
      from flow_run
    )
  `.execute(db);
}

async function createSteps(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("flow_run_step_next")
    .addColumn("run_id", "text", (column) =>
      column.notNull().references("flow_run_next.id").onDelete("cascade"),
    )
    .addColumn("seq", "integer", (column) => column.notNull())
    .addColumn("step_id", "text", (column) => column.notNull())
    .addColumn("round", "integer", (column) => column.notNull())
    .addColumn("parent_seq", "integer")
    .addColumn("attempt", "integer", (column) => column.notNull().defaultTo(0))
    .addColumn("session_id", "text")
    .addColumn("input_json", "text")
    .addColumn("output_json", "text")
    .addColumn("answer_json", "text")
    .addColumn("status", "text", (column) =>
      column.notNull().check(sql`status in ${STATUSES}`),
    )
    .addColumn("failure", "text")
    .addColumn("exit_code", "integer")
    .addColumn("signal", "text")
    .addColumn("start_commit", "text")
    .addColumn("merge_json", "text")
    .addColumn("workflow_run_id", "text")
    .addColumn("workflow_session_id", "text")
    .addColumn("started_at", "text", (column) => column.notNull())
    .addColumn("ended_at", "text")
    .addColumn("skipped_at", "text")
    .addColumn("skipped_to", "text")
    .addColumn("notify_failed_at", "text")
    .addColumn("budget_reached_at", "text")
    .addPrimaryKeyConstraint("flow_run_step_primary_key", ["run_id", "seq"])
    .addForeignKeyConstraint(
      "flow_run_step_parent_foreign",
      ["run_id", "parent_seq"],
      "flow_run_step_next",
      ["run_id", "seq"],
      (constraint) => constraint.onDelete("cascade"),
    )
    .modifyEnd(sql`strict`)
    .execute();
  await sql`
    insert into flow_run_step_next (
      run_id, seq, step_id, round, parent_seq, attempt, session_id, input_json,
      output_json, answer_json, status, failure, start_commit, merge_json,
      workflow_run_id, workflow_session_id, started_at, ended_at, skipped_at,
      notify_failed_at, budget_reached_at
    )
    select
      run_id, seq, step_id, round,
      case when exists (
        select 1 from flow_run_step as parent
        where parent.run_id = step.run_id and parent.seq = step.parent_seq
      ) then parent_seq end,
      case when rerun_at is null then 0 else 1 end,
      session_id, input_json, output_json, answer_json, status, failure,
      start_commit, merge_json, workflow_run_id, workflow_session_id,
      coalesce(rerun_at, started_at), ended_at, skipped_at, notify_failed_at,
      budget_reached_at
    from flow_run_step as step
    where exists (select 1 from flow_run where flow_run.id = step.run_id)
  `.execute(db);
}

async function createAttempts(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("flow_step_attempt")
    .addColumn("run_id", "text", (column) => column.notNull())
    .addColumn("seq", "integer", (column) => column.notNull())
    .addColumn("attempt", "integer", (column) => column.notNull())
    .addColumn("session_id", "text")
    .addColumn("status", "text", (column) =>
      column.check(sql`status in ${STATUSES}`),
    )
    .addColumn("failure", "text")
    .addColumn("exit_code", "integer")
    .addColumn("signal", "text")
    .addColumn("started_at", "text", (column) => column.notNull())
    .addColumn("ended_at", "text")
    .addPrimaryKeyConstraint("flow_step_attempt_primary_key", [
      "run_id",
      "seq",
      "attempt",
    ])
    .addForeignKeyConstraint(
      "flow_step_attempt_step_foreign",
      ["run_id", "seq"],
      "flow_run_step_next",
      ["run_id", "seq"],
      (constraint) => constraint.onDelete("cascade"),
    )
    .modifyEnd(sql`strict`)
    .execute();
  await sql`
    insert into flow_step_attempt (
      run_id, seq, attempt, status, started_at, ended_at
    )
    select
      step.run_id, step.seq, 0, json_extract(result.payload_json, '$.value.status'),
      step.started_at, result.created_at
    from flow_run_step as step
    left join flow_event as result on result.id = (
      select max(id) from flow_event
      where flow_event.run_id = step.run_id
        and flow_event.seq = step.seq
        and flow_event.type = 'step-result'
        and flow_event.created_at <= step.rerun_at
    )
    where step.rerun_at is not null
      and exists (select 1 from flow_run where flow_run.id = step.run_id)
  `.execute(db);
}

async function createScriptRuns(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("step_script_run_next")
    .addColumn("run_id", "text", (column) => column.notNull())
    .addColumn("seq", "integer", (column) => column.notNull())
    .addColumn("attempt", "integer", (column) => column.notNull())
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
    .addColumn("updated_at", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("step_script_run_primary_key", [
      "run_id",
      "seq",
      "attempt",
    ])
    .addForeignKeyConstraint(
      "step_script_run_step_foreign",
      ["run_id", "seq"],
      "flow_run_step_next",
      ["run_id", "seq"],
      (constraint) => constraint.onDelete("cascade"),
    )
    .modifyEnd(sql`strict`)
    .execute();
  await sql`
    insert into step_script_run_next (
      run_id, seq, attempt, script, status, ending, exit_code, signal,
      path_seen, missing_command, log, diff, started_at, ended_at, updated_at
    )
    select
      script.run_id, script.seq, step.attempt, script.script, script.status,
      script.ending, script.exit_code, script.signal, script.path_seen,
      script.missing_command, script.log, script.diff, script.started_at,
      script.ended_at, coalesce(script.ended_at, script.started_at)
    from step_script_run as script
    join flow_run_step_next as step
      on step.run_id = script.run_id
      and step.seq = script.seq
      and step.round = script.round
  `.execute(db);
}

async function createLanes(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("lane_worktree_next")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("run_id", "text", (column) => column.notNull())
    .addColumn("parent_seq", "integer", (column) => column.notNull())
    .addColumn("seq", "integer", (column) => column.notNull())
    .addColumn("name", "text", (column) => column.notNull())
    .addColumn("path", "text", (column) => column.notNull())
    .addColumn("status", "text", (column) =>
      column.notNull().check(sql`status in ('creating', 'ready', 'failed')`),
    )
    .addColumn("failure", "text")
    .addColumn("state_paths", "text")
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .addUniqueConstraint("lane_worktree_run_seq_unique", ["run_id", "seq"])
    .addForeignKeyConstraint(
      "lane_worktree_step_foreign",
      ["run_id", "parent_seq"],
      "flow_run_step_next",
      ["run_id", "seq"],
    )
    .modifyEnd(sql`strict`)
    .execute();
  await sql`
    insert into lane_worktree_next (
      id, task_id, run_id, parent_seq, seq, name, path, status, failure,
      state_paths, created_at, updated_at
    )
    select
      id, task_id, run_id,
      (
        select coalesce(
          max(case when play.seq < lane.seq then play.seq end), min(play.seq)
        )
        from flow_run_step_next as play
        where play.run_id = lane.run_id and play.parent_seq is null
      ),
      seq, name, path, status, failure, state_paths, created_at, updated_at
    from lane_worktree as lane
    where exists (
      select 1 from flow_run_step_next as play
      where play.run_id = lane.run_id and play.parent_seq is null
    )
  `.execute(db);
}

async function createIndexes(db: Kysely<any>): Promise<void> {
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
    .createIndex("flow_run_flow_index")
    .on("flow_run")
    .columns(["flow_name", "flow_level", "flow_repo_path", "started_at"])
    .execute();
  await db.schema
    .createIndex("flow_run_status_index")
    .on("flow_run")
    .column("status")
    .execute();
  await db.schema
    .createIndex("flow_run_step_session_id_index")
    .on("flow_run_step")
    .column("session_id")
    .execute();
  await db.schema
    .createIndex("flow_run_step_parent_index")
    .on("flow_run_step")
    .columns(["run_id", "parent_seq"])
    .execute();
  await db.schema
    .createIndex("flow_step_attempt_session_id_index")
    .on("flow_step_attempt")
    .column("session_id")
    .execute();
  await db.schema
    .createIndex("step_script_run_status_index")
    .on("step_script_run")
    .column("status")
    .execute();
  await db.schema
    .createIndex("lane_worktree_task_id_index")
    .on("lane_worktree")
    .column("task_id")
    .execute();
  await db.schema
    .createIndex("lane_worktree_step_index")
    .on("lane_worktree")
    .columns(["run_id", "parent_seq"])
    .execute();
}
