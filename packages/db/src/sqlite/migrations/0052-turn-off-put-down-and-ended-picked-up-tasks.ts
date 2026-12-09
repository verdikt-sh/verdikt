import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db
    .updateTable("picked_up_task")
    .set({ state: "off" })
    .where((where) =>
      where.or([
        where("put_down_at", "is not", null),
        where("member_task_state", "in", ["archived", "gone"]),
      ]),
    )
    .execute();
}
