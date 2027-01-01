import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("storage_move_proof")
    .addColumn("move_id", "text", (column) =>
      column
        .primaryKey()
        .notNull()
        .references("storage_move.id")
        .onDelete("cascade"),
    )
    .addColumn("files_json", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}
