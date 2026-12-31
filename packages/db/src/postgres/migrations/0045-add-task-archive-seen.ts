import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "the default is now(), which Postgres 11 and later evaluate once and keep in the catalog, so no row of task is written.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("task")
    .addColumn("archive_seen_at", "timestamptz", (column) =>
      column.defaultTo(sql`now()`),
    )
    .execute();
}
