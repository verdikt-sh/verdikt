import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  for (const table of ["document", "comment_thread", "comment"]) {
    await db.schema
      .alterTable(table)
      .addColumn("pruned_through", "timestamptz")
      .execute();
  }
}
