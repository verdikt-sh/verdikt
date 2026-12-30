import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("cost_exchange")
    .addColumn("resent_at", "text")
    .execute();
}
