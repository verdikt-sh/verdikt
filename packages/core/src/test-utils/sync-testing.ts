import type { INestApplicationContext } from "@nestjs/common";
import {
  COMMENT_DB,
  type CommentDb,
} from "@repo/core/modules/comment/database/comment.tables";
import {
  SHAREABLE_DOCUMENT_DB,
  type ShareableDocumentDb,
} from "@repo/core/modules/shareable-document/database/shareable-document.tables";
import {
  TASK_DB,
  type TaskDb,
} from "@repo/core/modules/task/database/task.tables";

const SEED_CHUNK = 50;

export interface SeededTask {
  id: string;
  orgId: string;
  owner: string;
  title: string;
  at: Date;
}

export async function seedArchivedTasks(
  module: INestApplicationContext,
  tasks: readonly SeededTask[],
): Promise<void> {
  const db = module.get<symbol, TaskDb>(TASK_DB);
  const rows = tasks.map(({ id, orgId, owner, title, at }, index) => ({
    id,
    org_id: orgId,
    owner,
    created_at: at,
    updated_at: at,
    title,
    repo_name: "platform",
    position: index,
    state: "archived",
    archived_at: at,
  }));
  for (let first = 0; first < rows.length; first += SEED_CHUNK) {
    await db
      .insertInto("task")
      .values(rows.slice(first, first + SEED_CHUNK))
      .execute();
  }
}

export async function retitleTask(
  module: INestApplicationContext,
  { id, title }: { id: string; title: string },
): Promise<void> {
  const db = module.get<symbol, TaskDb>(TASK_DB);
  await db.updateTable("task").set({ title }).where("id", "=", id).execute();
}

export async function handTaskTo(
  module: INestApplicationContext,
  { id, owner }: { id: string; owner: string },
): Promise<void> {
  const db = module.get<symbol, TaskDb>(TASK_DB);
  await db.updateTable("task").set({ owner }).where("id", "=", id).execute();
}

export interface WrittenBy {
  orgId: string;
  owner: string;
}

export async function writtenIn(
  module: INestApplicationContext,
  { orgId, owner }: WrittenBy,
): Promise<void> {
  const tasks = module.get<symbol, TaskDb>(TASK_DB);
  const comments = module.get<symbol, CommentDb>(COMMENT_DB);
  const documents = module.get<symbol, ShareableDocumentDb>(
    SHAREABLE_DOCUMENT_DB,
  );
  await tasks.updateTable("task").set({ org_id: orgId, owner }).execute();
  await comments
    .updateTable("comment_thread")
    .set((eb) => ({
      org_id: orgId,
      owner,
      resolved_by: eb
        .case()
        .when("resolved_by", "is", null)
        .then(null)
        .else(owner)
        .end(),
    }))
    .execute();
  await comments.updateTable("comment").set({ org_id: orgId, owner }).execute();
  await documents
    .updateTable("document")
    .set({ org_id: orgId, owner })
    .execute();
}
