import type { Kysely } from "kysely";

export const acknowledged = {
  destructive:
    "0062 copied, in the same transaction, every chain of `flow_run_chain` whose session and task still exist into `flow_run` and `flow_run_step`, and every row of `session` into `session_with_flow`; a chain no session or task holds can no longer go on, the rename gives the code back the table name it was released against, and the runner kept a VACUUM INTO copy of the database before migrating (ADR-0002).",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable("flow_run_chain").execute();
  await db.schema.dropTable("session").execute();
  await db.schema.alterTable("session_with_flow").renameTo("session").execute();
  await db.schema
    .createIndex("session_task_id_index")
    .on("session")
    .column("task_id")
    .execute();
}
