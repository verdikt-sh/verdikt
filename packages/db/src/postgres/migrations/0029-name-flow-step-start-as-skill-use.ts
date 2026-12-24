import type { Kysely } from "kysely";

export const acknowledged = {
  destructive:
    "only the server reads these columns, the rename loses no value, and an app whose upload an older server still running refuses sends it again",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("flow_step_start")
    .renameColumn("run", "flow_run")
    .execute();
  await db.schema
    .alterTable("flow_step_start")
    .renameColumn("step", "flow_step")
    .execute();
  await db.schema
    .alterTable("flow_step_start")
    .renameColumn("steps", "flow_steps")
    .execute();
}
