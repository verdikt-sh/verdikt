import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("load_upload")
    .addColumn("sent_subject", "text")
    .execute();
  await db.schema
    .alterTable("load_upload")
    .addColumn("sent_subject_id", "text")
    .execute();
  await db.schema
    .alterTable("load_upload")
    .addColumn("sent_part", "text")
    .execute();
}
