import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.alterTable("repo").addColumn("start_ref", "text").execute();
  await db.schema
    .alterTable("worktree")
    .addColumn("start_ref", "text")
    .execute();
}
