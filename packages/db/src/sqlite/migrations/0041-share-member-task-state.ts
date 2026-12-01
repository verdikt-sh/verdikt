import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("member_task")
    .addColumn("state", "text", (column) => column.notNull().defaultTo("on"))
    .execute();
  await db.schema
    .alterTable("picked_up_task")
    .addColumn("member_task_state", "text", (column) =>
      column.notNull().defaultTo("on"),
    )
    .execute();
}
