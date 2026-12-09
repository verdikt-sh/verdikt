import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("member_load_hour")
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("device_id", "text", (column) => column.notNull())
    .addColumn("hour", "timestamptz", (column) => column.notNull())
    .addColumn("subject", "text", (column) => column.notNull())
    .addColumn("subject_key", "text", (column) => column.notNull())
    .addColumn("part", "text", (column) => column.notNull())
    .addColumn("repo_name", "text")
    .addColumn("repo_remote", "text")
    .addColumn("task_id", "text")
    .addColumn("cpu_median", "real", (column) => column.notNull())
    .addColumn("cpu_peak", "real", (column) => column.notNull())
    .addColumn("memory_median", "bigint", (column) => column.notNull())
    .addColumn("memory_peak", "bigint", (column) => column.notNull())
    .addColumn("minutes", "integer", (column) => column.notNull())
    .addColumn("versions_json", "text", (column) => column.notNull())
    .addColumn("commits_json", "text", (column) => column.notNull())
    .addColumn("skills_json", "text", (column) => column.notNull())
    .addColumn("flows_json", "text", (column) => column.notNull())
    .addColumn("machine_chip", "text", (column) => column.notNull())
    .addColumn("machine_cores", "integer", (column) => column.notNull())
    .addColumn("machine_memory", "bigint", (column) => column.notNull())
    .addColumn("os", "text", (column) => column.notNull())
    .addColumn("os_version", "text", (column) => column.notNull())
    .addColumn("created_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("member_load_hour_pkey", [
      "device_id",
      "hour",
      "subject",
      "subject_key",
      "part",
    ])
    .execute();
  await db.schema
    .createIndex("member_load_hour_member_hour_index")
    .on("member_load_hour")
    .columns(["member_id", "hour"])
    .execute();
}
