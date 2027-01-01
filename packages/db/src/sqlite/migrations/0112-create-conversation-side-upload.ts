import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("conversation_side_upload")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("upload_id", "text", (column) =>
      column.notNull().references("conversation_upload.id").onDelete("cascade"),
    )
    .addColumn("path", "text", (column) => column.notNull())
    .addColumn("copy_id", "text", (column) => column.notNull())
    .addColumn("hash", "text", (column) => column.notNull())
    .addColumn("bytes", "integer", (column) => column.notNull())
    .addColumn("next_seq", "integer", (column) => column.notNull())
    .addColumn("sent_hash", "text")
    .addColumn("state", "text", (column) => column.notNull())
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("conversation_side_upload_path_index")
    .on("conversation_side_upload")
    .columns(["upload_id", "path"])
    .unique()
    .execute();
}
