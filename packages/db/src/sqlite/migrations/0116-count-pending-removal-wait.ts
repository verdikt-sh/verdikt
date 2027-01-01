import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("storage_pending_removal")
    .addColumn("waited_ms", "integer", (column) =>
      column.notNull().defaultTo(0),
    )
    .execute();
}
