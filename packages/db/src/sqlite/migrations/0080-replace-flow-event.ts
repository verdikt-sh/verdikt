import type { Kysely } from "kysely";

export const acknowledged = {
  destructive:
    "0079 copied every row of `flow_event` into `flow_event_budget_reached` in the same transaction, so dropping the old table loses nothing, and the rename gives the code back the table name it was released against.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable("flow_event").execute();
  await db.schema
    .alterTable("flow_event_budget_reached")
    .renameTo("flow_event")
    .execute();
  await db.schema
    .createIndex("flow_event_run_id_index")
    .on("flow_event")
    .columns(["run_id", "id"])
    .execute();
}
