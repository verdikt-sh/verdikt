import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { DatabaseMigrator } from "@repo/db/migrator/database-migrator";
import { postgresMigrations } from "@repo/db/postgres/postgres.migrations";
import { SYNCED_COLUMNS } from "@repo/db/synced/synced.database";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

interface SyncSeqColumn {
  data_type: string;
  is_nullable: string;
  column_default: string | null;
}

describe("the synced tables of the server's database", () => {
  let container: StartedPostgreSqlContainer;
  let db: Kysely<unknown>;

  beforeAll(async () => {
    container = await startPostgres();
    db = new Kysely<unknown>({
      dialect: new PostgresDialect({
        pool: new Pool({ connectionString: container.getConnectionUri() }),
      }),
    });
    await new DatabaseMigrator(db, postgresMigrations).migrateToLatest();
  });

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  const tables = [...Object.keys(SYNCED_COLUMNS), "label_name"];

  it.each(tables)(
    "number every row of %s with a sync_seq that is never null",
    async (table) => {
      const { rows } = await sql<SyncSeqColumn>`
        select data_type, is_nullable, column_default
        from information_schema.columns
        where table_schema = 'public' and table_name = ${table} and column_name = 'sync_seq'
      `.execute(db);

      expect(rows).toEqual([
        { data_type: "bigint", is_nullable: "NO", column_default: "0" },
      ]);
    },
  );

  it.each(tables)(
    "read the rows of %s after a number through an index on (org_id, sync_seq)",
    async (table) => {
      const { rows } = await sql<{ columns: string[] }>`
        select array_agg(attribute.attname::text order by key.position) as columns
        from pg_index index
        join pg_class class on class.oid = index.indrelid
        cross join lateral unnest(index.indkey) with ordinality as key(attnum, position)
        join pg_attribute attribute on attribute.attrelid = class.oid and attribute.attnum = key.attnum
        where class.relname = ${table} and class.relnamespace = 'public'::regnamespace
        group by index.indexrelid
      `.execute(db);

      expect(rows.map((row) => row.columns)).toContainEqual([
        "org_id",
        "sync_seq",
      ]);
    },
  );
});
