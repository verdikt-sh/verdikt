import type { Kysely } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db
    .updateTable("sync_organisation")
    .set({ cursor: 0 })
    .where((where) =>
      where.exists(
        where
          .selectFrom("automation")
          .select("automation.id")
          .whereRef("automation.org_id", "=", "sync_organisation.org_id")
          .whereRef("automation.owner", "=", "sync_organisation.owner")
          .where("automation.deleted_at", "is", null),
      ),
    )
    .execute();
}
