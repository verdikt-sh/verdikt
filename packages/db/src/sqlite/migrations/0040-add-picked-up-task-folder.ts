import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("picked_up_task")
    .addColumn("task_folder", "text")
    .execute();
  await db.schema
    .alterTable("picked_up_task")
    .addColumn("put_down_at", "text")
    .execute();
}
