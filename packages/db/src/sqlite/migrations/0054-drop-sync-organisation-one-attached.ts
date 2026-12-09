import type { Kysely } from "kysely";

export const acknowledged = {
  destructive:
    "several organisations attach at once (ADR-0183): the index only kept a second organisation from being attached, and no query reads through it.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .dropIndex("sync_organisation_one_attached_uidx")
    .ifExists()
    .execute();
}
