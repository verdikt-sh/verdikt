import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely's schema builder has no STRICT option, and `strict` is a fixed SQLite keyword that every SQLite since 3.37 reads the same way; the CHECKs list their values as literals.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("flow_conversation")
    .addColumn("task_id", "text", (column) =>
      column.primaryKey().notNull().references("task.id"),
    )
    .addColumn("session_id", "text", (column) => column.notNull())
    .addColumn("flow_id", "text", (column) => column.notNull())
    .addColumn("flow_name", "text", (column) => column.notNull())
    .addColumn("level", "text", (column) =>
      column.notNull().check(sql`level in ('project', 'personal')`),
    )
    .addColumn("path", "text", (column) => column.notNull())
    .addColumn("request", "text", (column) => column.notNull())
    .addColumn("purpose", "text", (column) =>
      column.notNull().check(sql`purpose in ('new', 'change')`),
    )
    .addColumn("before", "text")
    .addColumn("written_at", "text")
    .addColumn("created_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createIndex("flow_conversation_flow_id_index")
    .on("flow_conversation")
    .column("flow_id")
    .execute();
  await db.schema
    .createTable("new_flow_kept")
    .addColumn("flow_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("name", "text", (column) => column.notNull())
    .addColumn("path", "text", (column) => column.notNull())
    .addColumn("created_at", "text", (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
  await db.schema
    .createTable("worktree_next")
    .addColumn("task_id", "text", (column) => column.primaryKey().notNull())
    .addColumn("repo_id", "text", (column) => column.references("repo.id"))
    .addColumn("path", "text", (column) => column.notNull().unique())
    .addColumn("branch", "text", (column) => column.notNull())
    .addColumn("status", "text", (column) =>
      column.notNull().check(sql`status in ('creating', 'ready', 'failed')`),
    )
    .addColumn("failure", "text")
    .addColumn("created_at", "text", (column) => column.notNull())
    .addColumn("updated_at", "text", (column) => column.notNull())
    .addColumn("kind", "text", (column) =>
      column.notNull().defaultTo("worktree"),
    )
    .modifyEnd(sql`strict`)
    .execute();
}
