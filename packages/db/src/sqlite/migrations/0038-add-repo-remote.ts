import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.alterTable("task").addColumn("repo_remote", "text").execute();
  await db.schema
    .alterTable("member_task")
    .addColumn("repo_remote", "text")
    .execute();
}
