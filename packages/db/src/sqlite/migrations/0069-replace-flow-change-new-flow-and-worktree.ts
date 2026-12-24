import type { Kysely } from "kysely";

export const acknowledged = {
  destructive:
    "0068 copied, in the same transaction, every checkout task, which only a flow change or a new flow makes, into `flow_conversation` with what `flow_change` kept of it, one for each of its sessions no flow run plays, every row of `new_flow` without the columns `flow_conversation` now holds, and every row of `worktree` into a table that differs only by a `repo_id` that may be null; the renames give the code back the table names it knows, and the runner kept a VACUUM INTO copy of the database before migrating (ADR-0002).",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable("flow_change").execute();
  await db.schema.dropTable("new_flow").execute();
  await db.schema.alterTable("new_flow_kept").renameTo("new_flow").execute();
  await db.schema.dropTable("worktree").execute();
  await db.schema.alterTable("worktree_next").renameTo("worktree").execute();
  await db.schema
    .createIndex("worktree_repo_id_index")
    .on("worktree")
    .column("repo_id")
    .execute();
}
