import type { Kysely } from "kysely";

export const acknowledged = {
  destructive:
    "`outside_document` held the offers and the added documents of ADR-0078, which ADR-0168 removes: a task's documents are the files of its task folder only, nothing reads the table any more, and the files it named stay in the worktree.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable("outside_document").ifExists().execute();
}
