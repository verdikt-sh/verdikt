import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("worktree")
    .addColumn("kind", "text", (column) =>
      column.notNull().defaultTo("worktree"),
    )
    .execute();
}
