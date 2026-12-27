import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql: "the CHECK lists its values as literals.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("flow_conversation")
    .addColumn("kind", "text", (column) =>
      column
        .notNull()
        .defaultTo("flow")
        .check(sql`kind in ('flow', 'tool')`),
    )
    .execute();
  await db.schema
    .alterTable("flow_conversation")
    .addColumn("repo_id", "text")
    .execute();
}
