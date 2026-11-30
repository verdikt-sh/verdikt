import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("sync_counter")
    .addColumn("directory_seq", "bigint", (column) =>
      column.notNull().defaultTo(0),
    )
    .execute();
}
