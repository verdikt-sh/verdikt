import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("left_out_tool")
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("tool", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("left_out_tool_pk", ["task_id", "tool"])
    .modifyEnd(sql`strict`)
    .execute();
}
