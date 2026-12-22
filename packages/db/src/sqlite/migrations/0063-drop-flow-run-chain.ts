import type { Kysely } from "kysely";

export const acknowledged = {
  destructive:
    "0062 copied every chain of `flow_run_chain` that a session still holds into `flow_run` and `flow_run_step` in the same transaction, a chain no session holds can no longer go on, and the runner kept a VACUUM INTO copy of the database before migrating (ADR-0002).",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable("flow_run_chain").execute();
}
