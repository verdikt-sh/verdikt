import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.updateTable("sync_organisation").set({ cursor: 0 }).execute();
}
