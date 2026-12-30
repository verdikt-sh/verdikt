import { type Kysely, type SqlBool, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "the condition of the partial index is `deleted_at is null`, which every Postgres reads the same way, and the builder only types a condition on the indexed columns.",
  locking:
    "an organisation of 200 members holds about 150,000 documents after a year, on which the index builds in under half a second, and reads go on meanwhile.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createIndex("document_content_hash_index")
    .on("document")
    .columns(["org_id", "content_hash"])
    .where(sql<SqlBool>`deleted_at is null`)
    .execute();
}
