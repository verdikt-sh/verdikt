import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  const known = db
    .selectFrom("sync_organisation")
    .select("sync_organisation.org_id")
    .distinct();
  await db
    .insertInto("label_outbox_target")
    .columns(["org_id"])
    .expression(known)
    .execute();
  await db
    .insertInto("task_label_outbox")
    .columns([
      "org_id",
      "task_id",
      "key",
      "member_id",
      "revision",
      "changed_at",
    ])
    .expression((builder) =>
      builder
        .selectFrom("task_label")
        .select([
          "task_label.org_id",
          "task_label.task_id",
          "task_label.key",
          "task_label.set_by",
          builder.lit(1).as("revision"),
          "task_label.set_at",
        ])
        .where("task_label.org_id", "in", known),
    )
    .execute();
  await db
    .insertInto("known_label_name_outbox")
    .columns(["org_id", "name_id", "revision"])
    .expression((builder) =>
      builder
        .selectFrom("known_label_name")
        .select([
          "known_label_name.org_id",
          "known_label_name.id",
          builder.lit(1).as("revision"),
        ])
        .where("known_label_name.org_id", "in", known),
    )
    .execute();
  await db
    .insertInto("shared_task_name")
    .columns(["task_id", "org_id", "title", "repo_name"])
    .expression((builder) =>
      builder
        .selectFrom("member_task")
        .select([
          "member_task.id",
          "member_task.org_id",
          "member_task.title",
          "member_task.repo_name",
        ]),
    )
    .execute();
  await db.updateTable("sync_organisation").set({ cursor: 0 }).execute();
}
