import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("comment")
    .addColumn("written_with", "text")
    .execute();
  await db.schema
    .alterTable("member_comment")
    .addColumn("written_with", "text")
    .execute();
}
