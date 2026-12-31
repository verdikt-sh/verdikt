import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "the builder has no `distinct on`, which picks the last document that named a content; the table is new, and the read of `document` lets its writes go on.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("replaced_document")
    .addColumn("org_id", "text", (column) => column.notNull())
    .addColumn("content_hash", "text", (column) => column.notNull())
    .addColumn("size", "integer", (column) => column.notNull())
    .addColumn("owner", "text", (column) => column.notNull())
    .addColumn("task_id", "text", (column) => column.notNull())
    .addColumn("replaced_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("replaced_document_pkey", [
      "org_id",
      "content_hash",
    ])
    .execute();
  await sql`
    insert into replaced_document
      (org_id, content_hash, size, owner, task_id, replaced_at)
    select distinct on (org_id, content_hash)
      org_id, content_hash, size, owner, task_id, deleted_at
    from document
    where deleted_at is not null
      and pruned_through is null
      and not exists (
        select 1 from document as pruned
        where pruned.org_id = document.org_id
          and pruned.content_hash = document.content_hash
          and pruned.pruned_through is not null
      )
    order by org_id, content_hash, deleted_at desc`.execute(db);
}
