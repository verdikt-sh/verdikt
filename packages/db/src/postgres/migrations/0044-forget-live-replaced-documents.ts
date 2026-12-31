import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "the condition compares two tables the builder does not know here; it deletes only the record that a content was replaced, while a live document still has that content.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    delete from replaced_document
    where exists (
      select 1 from document
      where document.org_id = replaced_document.org_id
        and document.content_hash = replaced_document.content_hash
        and document.deleted_at is null
    )`.execute(db);
}
