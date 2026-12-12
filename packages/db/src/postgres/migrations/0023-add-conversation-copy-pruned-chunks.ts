import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("conversation_copy")
    .addColumn("pruned_chunks", "integer", (column) =>
      column.notNull().defaultTo(0),
    )
    .execute();
}
