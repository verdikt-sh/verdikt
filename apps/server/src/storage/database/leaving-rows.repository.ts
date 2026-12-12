import { type Kysely, type RawBuilder, sql, type SqlBool } from "kysely";

import type { StorageLimits } from "~/storage/domain/storage-policy";
import type { StoredSize } from "~/storage/domain/stored-kind";

const DAY_MS = 86_400_000;

const ROWS_PER_DELETE = 5_000;

interface StoredRows<Tables, Table extends keyof Tables & string> {
  table: Table;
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

function leavingRows<Tables, Table extends keyof Tables & string>({
  rows,
  limits,
  now,
}: StoredRowsPrune<Tables, Table>): RawBuilder<{
  place: string;
  dated: Date;
  bytes: string;
}> {
  const table = sql.ref(rows.table);
  const scope =
    rows.organizationId === null
      ? sql`true`
      : sql`org_id = ${rows.organizationId}`;
  return sql`
    select place, dated, bytes from (
      select
        ctid as place,
        ${sql.ref(rows.date)} as dated,
        pg_column_size(${table}.*) as bytes,
        sum(pg_column_size(${table}.*)) over (
          order by ${sql.ref(rows.date)} desc, ctid desc
          rows unbounded preceding
        ) as newer_bytes
      from ${sql.table(rows.table)}
      where ${scope}
    ) sized
    where ${leaving({ limits, now, date: sql`dated`, newerBytes: sql`newer_bytes` })}`;
}

export async function sizeOfLeavingRows<
  Tables,
  Table extends keyof Tables & string,
>(
  db: Kysely<Tables>,
  prune: StoredRowsPrune<Tables, Table>,
): Promise<StoredSize> {
  const { rows } = await sql<{
    bytes: string | null;
    count: string;
  }>`select sum(bytes) as bytes, count(*) as count from (${leavingRows(prune)}) leaving`.execute(
    db,
  );
  return { bytes: Number(rows[0]?.bytes), count: Number(rows[0]?.count) };
}

export async function deleteLeavingRows<
  Tables,
  Table extends keyof Tables & string,
>(db: Kysely<Tables>, prune: StoredRowsPrune<Tables, Table>): Promise<void> {
  let deleted = ROWS_PER_DELETE;
  while (deleted >= ROWS_PER_DELETE) {
    const result = await sql`
      delete from ${sql.table(prune.rows.table)}
      where ctid = any(array(
        select place from (${leavingRows(prune)}) leaving
        order by dated, place
        limit ${ROWS_PER_DELETE}
      ))`.execute(db);
    deleted = Number(result.numAffectedRows ?? 0n);
  }
}
