import { type Kysely, sql } from "kysely";

const SESSION_COLUMNS = [
  "id",
  "task_id",
  "conversation_id",
  "title",
  "prompt",
  "state",
  "started",
  "model",
  "effort",
  "permission_mode",
  "fast_mode",
  "last_active_at",
  "created_at",
  "updated_at",
  "status",
  "conversation_file",
  "marked_unread",
  "archived_at",
  "pending_prompt",
  "step_instruction",
  "step_index",
] as const;

export const acknowledged = {
  rawSql:
    "kysely builds no recursive query, and the recursive CTE, json_each, json_extract, json_insert and json_array_length are SQLite's own, read the same way since 3.38; the step ids follow the rule of the app's step ids: the skill, then -2, -3… until the id is free.",
};

const SKILL = sql`json_extract(chain.flow_snapshot, '$.value.steps[' || (ids.pos + 1) || '].skill')`;

const FREE_ID = sql`coalesce(
  (select ${SKILL} where not exists (
     select 1 from json_each(ids.used) as taken where taken.value = ${SKILL})),
  (select ${SKILL} || '-' || suffix.n from suffix
    where not exists (
      select 1 from json_each(ids.used) as taken
       where taken.value = ${SKILL} || '-' || suffix.n)
    order by suffix.n limit 1))`;

const CHAINS = sql`
  with recursive
    link(run_id, session_id, step_index, next_session_id, created_at, updated_at) as (
      select head.session_id, head.session_id, head.step_index, head.next_session_id,
             head.created_at, head.updated_at
        from flow_run_chain as head
       where not exists (
         select 1 from flow_run_chain as before
          where before.next_session_id = head.session_id)
      union
      select link.run_id, chain.session_id, chain.step_index, chain.next_session_id,
             chain.created_at, chain.updated_at
        from link
        join flow_run_chain as chain on chain.session_id = link.next_session_id
    ),
    suffix(n) as (
      select 2
      union all
      select n + 1 from suffix where n < 1000
    ),
    ids(run_id, pos, used) as (
      select session_id, -1, json('[]') from flow_run_chain
       where session_id in (select run_id from link)
      union all
      select ids.run_id, ids.pos + 1, json_insert(ids.used, '$[#]', ${FREE_ID})
        from ids
        join flow_run_chain as chain on chain.session_id = ids.run_id
       where ids.pos + 1 < json_array_length(chain.flow_snapshot, '$.value.steps')
    ),
    run(id, task_id, flow_ref, flow_snapshot, last_step, steps, started_at, ended_at) as (
      select head.session_id,
             (select session.task_id from link
                join session on session.id = link.session_id
               where link.run_id = head.session_id
               order by link.step_index limit 1),
             head.flow_ref, head.flow_snapshot,
             (select max(link.step_index) from link where link.run_id = head.session_id),
             json_array_length(head.flow_snapshot, '$.value.steps'),
             head.created_at,
             (select link.updated_at from link
               where link.run_id = head.session_id and link.next_session_id is null
               limit 1)
        from flow_run_chain as head
       where head.session_id in (select run_id from link)
    )`;

export async function up(db: Kysely<any>): Promise<void> {
  await sql`${CHAINS}
    insert into flow_run (id, task_id, flow_name, flow_ref, flow_source, flow_snapshot,
                          status, started_at, ended_at, created_at, updated_at)
    select run.id, run.task_id, json_extract(run.flow_snapshot, '$.value.name'),
           run.flow_ref, null, run.flow_snapshot,
           case when run.last_step >= run.steps - 1 then 'success' else 'waiting' end,
           run.started_at,
           case when run.last_step >= run.steps - 1 then run.ended_at else null end,
           run.started_at, run.ended_at
      from run
     where run.task_id is not null`.execute(db);
  await sql`${CHAINS}
    insert into flow_run_step (run_id, seq, step_id, round, parent_seq, session_id,
                               input_json, output_json, status, started_at, ended_at)
    select link.run_id, link.step_index, json_extract(ids.used, '$[#-1]'), 0, null,
           link.session_id, null, null,
           case when link.next_session_id is null then flow_run.status else 'success' end,
           link.created_at,
           case
             when link.next_session_id is not null then link.updated_at
             else flow_run.ended_at
           end
      from link
      join flow_run on flow_run.id = link.run_id
      join ids on ids.run_id = link.run_id and ids.pos = link.step_index`.execute(
    db,
  );
  await db
    .insertInto("session_with_flow")
    .columns([...SESSION_COLUMNS])
    .expression(db.selectFrom("session").select([...SESSION_COLUMNS]))
    .execute();
}
