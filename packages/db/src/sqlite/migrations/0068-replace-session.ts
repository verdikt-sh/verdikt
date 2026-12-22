import type { Kysely } from "kysely";

export const acknowledged = {
  destructive:
    "0067 copied every row of `session` into `session_shared_conversation` in the same transaction, so dropping the old table loses nothing, and the rename gives the code back the table name it was released against.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable("session").execute();
  await db.schema
    .alterTable("session_shared_conversation")
    .renameTo("session")
    .execute();
  await db.schema
    .createIndex("session_task_id_index")
    .on("session")
    .column("task_id")
    .execute();
}
