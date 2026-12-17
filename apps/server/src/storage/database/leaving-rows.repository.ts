import { type Kysely, type RawBuilder, sql, type SqlBool } from "kysely";

import type { StorageLimits } from "~/storage/domain/storage-policy";
import type { StoredSize } from "~/storage/domain/stored-kind";

const DAY_MS = 86_400_000;

const ROWS_PER_DELETE = 5_000;

interface StoredRows<Tables, Table extends keyof Tables & string> {
  table: Table | readonly Table[];
  date: keyof Tables[Table] & string;
  organizationId: string | null;
}

export interface RowPrune {
  limits: StorageLimits;
  now: Date;
}

interface StoredRowsPrune<
  Tables,
  Table extends keyof Tables & string,
> extends RowPrune {
  rows: StoredRows<Tables, Table>;
}

interface LeavingRows extends RowPrune {
  date: RawBuilder<unknown>;
  newerBytes: RawBuilder<unknown>;
}

export function leaving({
  limits: { keep, maxAgeDays, maxBytes },
  now,
  date,
  newerBytes,
}: LeavingRows): RawBuilder<SqlBool> {
  if (!keep) {
    return sql<SqlBool>`true`;
  }
  const tooOld =
    maxAgeDays === null
      ? sql`false`
      : sql`${date} < ${new Date(now.getTime() - maxAgeDays * DAY_MS)}`;
  const tooMuch =
    maxBytes === null ? sql`false` : sql`${newerBytes} > ${String(maxBytes)}`;
  return sql<SqlBool>`(${tooOld} or ${tooMuch})`;
}

function tablesOf<Tables, Table extends keyof Tables & string>(
  rows: StoredRows<Tables, Table>,
): readonly Table[] {
  return typeof rows.table === "string" ? [rows.table] : rows.table;
}

function storedRows<Tables, Table extends keyof Tables & string>(
  rows: StoredRows<Tables, Table>,
): RawBuilder<{ source: string; place: string; dated: Date; bytes: string }> {
  const scope =
    rows.organizationId === null
      ? sql`true`
      : sql`org_id = ${rows.organizationId}`;
  return sql.join(
    tablesOf(rows).map(
      (table) => sql`
        select
          ${table}::text as source,
          ctid as place,
          ${sql.ref(rows.date)} as dated,
          pg_column_size(${sql.ref(table)}.*) as bytes
        from ${sql.table(table)}
        where ${scope}`,
    ),
    sql` union all `,
  );
}

function leavingRows<Tables, Table extends keyof Tables & string>({
  rows,
  limits,
  now,
}: StoredRowsPrune<Tables, Table>): RawBuilder<{
  source: string;
  place: string;
  dated: Date;
  bytes: string;
  newer_rows: string;
}> {
  return sql`
    select source, place, dated, bytes, newer_rows from (
      select
        source,
        place,
        dated,
        bytes,
        sum(bytes) over (newest_first rows unbounded preceding) as newer_bytes,
        row_number() over newest_first as newer_rows
      from (${storedRows(rows)}) stored
      window newest_first as (order by dated desc, source desc, place desc)
    ) sized
    where ${leaving({ limits, now, date: sql`dated`, newerBytes: sql`newer_bytes` })}`;
}

async function sizeOf<Tables>(
  db: Kysely<Tables>,
  rows: RawBuilder<unknown>,
): Promise<StoredSize> {
  const { rows: sizes } = await sql<{
    bytes: string | null;
    count: string;
  }>`select sum(bytes) as bytes, count(*) as count from (${rows}) counted`.execute(
    db,
  );
  return { bytes: Number(sizes[0]?.bytes), count: Number(sizes[0]?.count) };
}

export function sizeOfStoredRows<Tables, Table extends keyof Tables & string>(
  db: Kysely<Tables>,
  rows: StoredRows<Tables, Table>,
): Promise<StoredSize> {
  return sizeOf(db, storedRows(rows));
}

export function sizeOfLeavingRows<Tables, Table extends keyof Tables & string>(
  db: Kysely<Tables>,
  prune: StoredRowsPrune<Tables, Table>,
): Promise<StoredSize> {
  return sizeOf(db, leavingRows(prune));
}

export async function deleteLeavingRows<
  Tables,
  Table extends keyof Tables & string,
>(db: Kysely<Tables>, prune: StoredRowsPrune<Tables, Table>): Promise<void> {
  const tables = tablesOf(prune.rows);
  const deletes = tables.map(
    (table, index) => sql`
      ${sql.raw(`deleted_${index}`)} as (
        delete from ${sql.table(table)}
        where ctid = any(array(
          select place from batch where source = ${table}
        ))
        returning 1
      )`,
  );
  const counts = tables.map(
    (_, index) => sql`(select count(*) from ${sql.raw(`deleted_${index}`)})`,
  );
  let deleted = ROWS_PER_DELETE;
  while (deleted >= ROWS_PER_DELETE) {
    const { rows } = await sql<{ deleted: string }>`
      with batch as (
        select source, place from (${leavingRows(prune)}) leaving
        order by newer_rows desc
        limit ${ROWS_PER_DELETE}
      ),
      ${sql.join(deletes)}
      select ${sql.join(counts, sql` + `)} as deleted`.execute(db);
    deleted = Number(rows[0]?.deleted ?? 0);
  }
}
