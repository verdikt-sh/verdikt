import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way; the CHECK lists the event types as literals, which every SQLite reads the same way.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("flow_event_budget_reached")
    .addColumn("id", "text", (column) => column.primaryKey().notNull())
    .addColumn("run_id", "text", (column) =>
      column.notNull().references("flow_run.id").onDelete("cascade"),
    )
    .addColumn("seq", "integer")
    .addColumn("type", "text", (column) =>
      column
        .notNull()
        .check(
          sql`type in ('step-start', 'step-output', 'step-result', 'suspended', 'resumed', 'finish', 'budget-reached')`,
        ),
    )
    .addColumn("payload_json", "text", (column) => column.notNull())
    .addColumn("created_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}
