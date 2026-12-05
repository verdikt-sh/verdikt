import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("friction")
    .addColumn("member_id", "text", (column) => column.notNull())
    .addColumn("id", "text", (column) => column.notNull())
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("session_id", "text", (column) => column.notNull())
    .addColumn("repo_name", "text", (column) => column.notNull())
    .addColumn("repo_remote", "text")
    .addColumn("sentence", "text", (column) => column.notNull())
    .addColumn("model", "text", (column) => column.notNull())
    .addColumn("claude_code_version", "text")
    .addColumn("reported_at", "timestamptz", (column) => column.notNull())
    .addColumn("received_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("friction_pkey", ["member_id", "id"])
    .execute();
  await db.schema
    .createIndex("friction_org_reported_at_index")
    .on("friction")
    .columns(["org_id", "reported_at"])
    .execute();
}
