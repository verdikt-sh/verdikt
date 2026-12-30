import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db
    .updateTable("tool_call")
    .set((eb) => ({
      org_id: eb
        .selectFrom("task")
        .select("task.org_id")
        .whereRef("task.id", "=", "tool_call.task_id"),
    }))
    .where("tool_call.task_id", "is not", null)
    .execute();
}
