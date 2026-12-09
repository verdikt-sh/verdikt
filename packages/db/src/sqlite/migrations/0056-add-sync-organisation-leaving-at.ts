import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("sync_organisation")
    .addColumn("leaving_at", "text")
    .execute();
}
