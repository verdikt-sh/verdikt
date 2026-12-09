import { type Kysely, sql } from "kysely";

export const acknowledged = {
  rawSql:
    "kysely builds no insert from a select that shapes JSON, and json_object, json_extract and strftime are SQLite's own functions, read the same way since 3.38; insert or ignore keeps a value the app already wrote.",
};

export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    insert or ignore into preference (name, value, created_at, updated_at)
    select 'currentOrganisation',
           json_object('v', 1, 'value', org_id),
           strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
           strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      from sync_organisation
     where attached = 1
     limit 1
  `.execute(db);
  await sql`
    insert or ignore into preference (name, value, created_at, updated_at)
    select 'organisationIdentities',
           json_object('v', 1, 'value', json_object(
             json_extract(value, '$.value.orgId'),
             json(json_extract(value, '$.value')))),
           created_at,
           updated_at
      from preference
     where name = 'organisationIdentity'
       and json_extract(value, '$.value.orgId') is not null
  `.execute(db);
}
