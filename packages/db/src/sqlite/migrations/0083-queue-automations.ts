import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db
    .insertInto("automation_outbox_target")
    .columns(["org_id"])
    .expression(db.selectFrom("task_activity_outbox_target").select("org_id"))
    .execute();
  await db
    .insertInto("automation_outbox")
    .columns(["org_id", "automation_id", "revision"])
    .expression((builder) =>
      builder
        .selectFrom("automation")
        .innerJoin("sync_organisation", (join) =>
          join
            .onRef("sync_organisation.org_id", "=", "automation.org_id")
            .onRef("sync_organisation.owner", "=", "automation.owner"),
        )
        .select([
          "automation.org_id",
          "automation.id",
          builder.lit(1).as("revision"),
        ])
        .where("automation.deleted_at", "is", null),
    )
    .execute();
  await db.updateTable("sync_organisation").set({ cursor: 0 }).execute();
}
