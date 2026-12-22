import type { Kysely } from "kysely";

export const acknowledged = {
  destructive:
    "0082 copied every row of `step_script_run` into `step_script_run_budget` in the same transaction, so dropping the old table loses nothing, and the rename gives the code back the table name it was released against.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable("step_script_run").execute();
  await db.schema
    .alterTable("step_script_run_budget")
    .renameTo("step_script_run")
    .execute();
  await db.schema
    .createIndex("step_script_run_run_id_index")
    .on("step_script_run")
    .columns(["run_id", "seq"])
    .execute();
}
