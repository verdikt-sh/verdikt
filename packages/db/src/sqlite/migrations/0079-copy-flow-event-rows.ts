import type { Kysely } from "kysely";

const COLUMNS = [
  "id",
  "run_id",
  "seq",
  "type",
  "payload_json",
  "created_at",
] as const;

export async function up(db: Kysely<any>): Promise<void> {
  await db
    .insertInto("flow_event_budget_reached")
    .columns([...COLUMNS])
    .expression(db.selectFrom("flow_event").select([...COLUMNS]))
    .execute();
}
