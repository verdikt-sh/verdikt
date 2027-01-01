import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "strftime is SQLite's own function, which writes the time of the migration as the app writes its times: when a task was last turned was never kept, so it counts as turned now, never as old.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db
    .updateTable("picked_up_task")
    .set({ updated_at: sql`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` })
    .execute();
}
