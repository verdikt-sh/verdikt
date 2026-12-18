import type { Kysely } from "kysely";

const BASE_COLUMNS = [
  "base_ref",
  "base_commit",
  "base_remote",
  "base_fetch",
  "base_fetched_at",
] as const;

export async function up(db: Kysely<any>): Promise<void> {
  for (const column of BASE_COLUMNS) {
    await db.schema.alterTable("worktree").addColumn(column, "text").execute();
  }
}
