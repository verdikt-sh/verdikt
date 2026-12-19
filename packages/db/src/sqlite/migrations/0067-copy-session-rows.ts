import type { Kysely } from "kysely";

const COLUMNS = [
  "id",
  "task_id",
  "conversation_id",
  "title",
  "prompt",
  "state",
  "started",
  "model",
  "effort",
  "permission_mode",
  "fast_mode",
  "last_active_at",
  "created_at",
  "updated_at",
  "status",
  "conversation_file",
  "marked_unread",
  "archived_at",
  "pending_prompt",
  "step_instruction",
  "step_index",
] as const;

export async function up(db: Kysely<any>): Promise<void> {
  await db
    .insertInto("session_shared_conversation")
    .columns([...COLUMNS])
    .expression(db.selectFrom("session").select([...COLUMNS]))
    .execute();
}
