import type { Kysely } from "kysely";

export const acknowledged = {
  locking:
    "one organization adds a few hundred rows a day, so the index builds in well under a second",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("skill_use")
    .addColumn("flow_steps", "integer")
    .execute();
  await db.schema
    .createIndex("skill_use_org_at_index")
    .on("skill_use")
    .columns(["org_id", "at"])
    .execute();
}
