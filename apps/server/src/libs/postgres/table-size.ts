import { type Kysely, sql } from "kysely";

import type { StoredSize } from "~/storage/domain/stored-kind";

const COUNTED_EXACTLY = 10_000;

interface MeasuredTables<Tables, Table extends keyof Tables & string> {
  tables: readonly Table[];
  counted: Table;
}

export async function sizeOfTables<Tables, Table extends keyof Tables & string>(
  db: Kysely<Tables>,
  { tables, counted }: MeasuredTables<Tables, Table>,
): Promise<StoredSize> {
  const sizes = tables.map(
    (table) => sql`pg_total_relation_size(${table}::regclass)`,
  );
  const { rows } = await sql<{ bytes: string; about: string }>`
    select
      (${sql.join(sizes, sql` + `)}) as bytes,
      (
        select reltuples::bigint from pg_class
        where oid = ${counted}::regclass
      ) as about`.execute(db);
  const about = Number(rows[0]?.about ?? 0);
  return {
    bytes: Number(rows[0]?.bytes ?? 0),
    count: about > COUNTED_EXACTLY ? about : await countOf(db, counted),
  };
}

async function countOf<Tables>(
  db: Kysely<Tables>,
  table: keyof Tables & string,
): Promise<number> {
  const { rows } = await sql<{ count: string }>`
    select count(*) as count from ${sql.table(table)}`.execute(db);
  return Number(rows[0]?.count ?? 0);
}
