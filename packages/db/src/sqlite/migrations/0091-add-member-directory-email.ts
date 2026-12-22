import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("member_directory")
    .addColumn("email", "text")
    .execute();
}
