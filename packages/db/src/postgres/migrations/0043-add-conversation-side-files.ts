import { type Kysely, type SqlBool, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "the condition of the partial index is `side_of is not null`, which every Postgres reads the same way, and the builder only types a condition on the indexed columns.",
  locking:
    "an organisation holds one row per conversation, some tens of thousands after a year, and none matches the partial index when it is built, so it builds in milliseconds.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("conversation_copy")
    .addColumn("side_of", "text")
    .addColumn("side_path", "text")
    .addColumn("whole_hash", "text")
    .execute();
  await db.schema
    .createIndex("conversation_copy_side_of_index")
    .on("conversation_copy")
    .columns(["side_of", "side_path"])
    .where(sql<SqlBool>`side_of is not null`)
    .execute();
}
