import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("picked_up_task")
    .addColumn("updated_at", "text", (column) =>
      column.notNull().defaultTo("9999-12-31T00:00:00.000Z"),
    )
    .execute();
}
