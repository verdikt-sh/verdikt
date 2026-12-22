import type { Kysely } from "kysely";

const COLUMNS = [
  "id",
  "run_id",
  "seq",
  "round",
  "task_id",
  "script",
  "status",
  "ending",
  "exit_code",
  "signal",
  "path_seen",
  "missing_command",
  "log",
  "diff",
  "started_at",
  "ended_at",
] as const;

export async function up(db: Kysely<any>): Promise<void> {
  await db
    .insertInto("step_script_run_budget")
    .columns([...COLUMNS])
    .expression(db.selectFrom("step_script_run").select([...COLUMNS]))
    .execute();
}
