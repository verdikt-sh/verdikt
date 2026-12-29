import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely has no typed json_extract, which is SQLite's own, read the same way since 3.38, as is json_valid; upload_json has kept the date an upload starts from at $.value.since in both of its versions, and one that cannot be read counts as holding none.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await db
    .insertInto("automation_outbox_target")
    .orIgnore()
    .columns(["org_id"])
    .expression(db.selectFrom("sync_organisation").select("org_id").distinct())
    .execute();
  await sql`
    insert or ignore into automation_outbox (org_id, automation_id, revision)
    select automation.org_id, automation.id, 1
      from automation
      join (
        select org_id, owner, upload_phase, upload_updated_at, upload_id,
               case
                 when upload_phase is null then detached_at
                 else coalesce(
                   case when json_valid(upload_json)
                     then json_extract(upload_json, '$.value.since') end,
                   case when detached_at is not null then '' end)
               end as since
          from sync_organisation
         where attached = 0 or stage <> 'live'
      ) as unsent
        on unsent.org_id = automation.org_id and unsent.owner = automation.owner
     where case
             when unsent.since is null then automation.deleted_at is null
             else automation.updated_at >= unsent.since
           end
       and (unsent.upload_phase is null
            or unsent.upload_phase <> 'automations'
            or unsent.upload_id is null
            or (automation.updated_at, automation.id)
               > (unsent.upload_updated_at, unsent.upload_id))
       and not (automation.device_id is not null
                and automation.updated_at < automation.checked_until
                and not exists (
                  select 1 from automation_occurrence
                   where automation_id = automation.id))
  `.execute(db);
}
