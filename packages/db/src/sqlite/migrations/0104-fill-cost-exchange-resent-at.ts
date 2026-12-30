import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely has no typed json_extract, which is SQLite's own, read the same way since 3.38, as is json_valid; upload_json keeps when the last resend started at $.value.resends.startedAt, and one that cannot be read counts as holding none.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    update cost_exchange
       set resent_at = (
         select case when json_valid(upload_json)
                  then json_extract(upload_json, '$.value.resends.startedAt')
                end
           from sync_organisation
          where sync_organisation.org_id = cost_exchange.org_id
            and sync_organisation.owner = cost_exchange.member_id)
  `.execute(db);
  await db
    .updateTable("cost_exchange")
    .set({ resent_at: null })
    .whereRef("opened_at", "<", "resent_at")
    .execute();
}
