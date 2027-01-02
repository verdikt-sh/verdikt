import { type Kysely, type RawBuilder, sql, type SqlBool } from "kysely";

import {
  lockArchivedTasks,
  ofArchivedTask,
} from "~/libs/postgres/archived-tasks";
import { isPruneGranted } from "~/libs/postgres/prune-grant";
import { textArray } from "~/libs/postgres/text-array";
import type { RowDeletion, RowPrune } from "~/storage/domain/row-prune";
import type { StoredShare, StoredSize } from "~/storage/domain/stored-kind";

const DAY_MS = 86_400_000;

const ROWS_PER_DELETE = 5_000;

const TASKS_PER_DELETE = 100;

const NOTHING_DELETED: StoredSize = { bytes: 0, count: 0 };

interface StoredRows<Tables, Table extends keyof Tables & string> {
  table: Table | readonly Table[];
  date: keyof Tables[Table] & string;
  organizationId: string | null;
}

interface StoredRowsPrune<
  Tables,
  Table extends keyof Tables & string,
> extends RowPrune {
  rows: StoredRows<Tables, Table>;
}

interface StoredRowsDeletion<
  Tables,
  Table extends keyof Tables & string,
> extends RowDeletion {
  rows: StoredRows<Tables, Table>;
}

interface ArchivedRowsPrune<
  Tables,
  Table extends keyof Tables & string,
> extends StoredRowsDeletion<Tables, Table> {
  archivedBefore: Date;
}

interface LeavingRows extends RowPrune {
  date: RawBuilder<unknown>;
  newerBytes: RawBuilder<unknown>;
  archived: RawBuilder<SqlBool>;
}

export function leaving({
  limits: { keep, maxAgeDays, maxBytes },
  now,
  date,
  newerBytes,
  archived,
}: LeavingRows): RawBuilder<SqlBool> {
  if (!keep) {
    return sql<SqlBool>`true`;
  }
  const tooOld =
    maxAgeDays === null
      ? sql`false`
      : sql`${date} < ${new Date(now.getTime() - maxAgeDays * DAY_MS)}`;
  const tooMuch =
    maxBytes === null
      ? sql`false`
      : sql`${newerBytes} > ${String(maxBytes)}::numeric`;
  return sql<SqlBool>`(${archived} or ${tooOld} or ${tooMuch})`;
}

function tablesOf<Tables, Table extends keyof Tables & string>(
  rows: StoredRows<Tables, Table>,
): readonly Table[] {
  return typeof rows.table === "string" ? [rows.table] : rows.table;
}

function scopeOf<Tables, Table extends keyof Tables & string>(
  rows: StoredRows<Tables, Table>,
): RawBuilder<SqlBool> {
  return rows.organizationId === null
    ? sql<SqlBool>`true`
    : sql<SqlBool>`org_id = ${rows.organizationId}`;
}

function storedRows<Tables, Table extends keyof Tables & string>(
  rows: StoredRows<Tables, Table>,
): RawBuilder<{
  source: string;
  place: string;
  dated: Date;
  member_id: string;
  task_id: string | null;
  bytes: string;
}> {
  return sql.join(
    tablesOf(rows).map(
      (table) => sql`
        select
          ${table}::text as source,
          ctid as place,
          ${sql.ref(rows.date)} as dated,
          member_id,
          task_id,
          pg_column_size(${sql.ref(table)}.*) as bytes
        from ${sql.table(table)}
        where ${scopeOf(rows)}`,
    ),
    sql` union all `,
  );
}

interface RowPlace {
  source: string;
  place: string;
  dated: string;
}

function oldestRows<Tables, Table extends keyof Tables & string>(
  rows: StoredRows<Tables, Table>,
  newest: RowPlace,
): RawBuilder<{ source: string; place: string }> {
  const dated = sql.join(
    tablesOf(rows).map(
      (table) => sql`
        select
          ${table}::text as source,
          ctid as place,
          ${sql.ref(rows.date)} as dated
        from ${sql.table(table)}
        where ${scopeOf(rows)}
          and ${sql.ref(rows.date)} <= ${newest.dated}::timestamptz`,
    ),
    sql` union all `,
  );
  return sql`
    select source, place from (${dated}) stored
    where (dated, source, place) <= (
      ${newest.dated}::timestamptz, ${newest.source}::text, ${newest.place}::tid
    )
    order by dated, source, place
    limit ${ROWS_PER_DELETE}`;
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
        archived,
        sum(bytes) filter (where not archived) over (
          newest_first rows unbounded preceding
        ) as newer_bytes,
        row_number() over newest_first as newer_rows
      from (
        select
          kept.*,
          ${ofArchivedTask(sql`task_id`, limits.archivedBefore)} as archived
        from (${storedRows(rows)}) kept
      ) stored
      window newest_first as (order by dated desc, source desc, place desc)
    ) sized
    where ${leaving({ limits, now, date: sql`dated`, newerBytes: sql`newer_bytes`, archived: sql`archived` })}`;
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

export async function sharesOfStoredRows<
  Tables,
  Table extends keyof Tables & string,
>(db: Kysely<Tables>, rows: StoredRows<Tables, Table>): Promise<StoredShare[]> {
  const { rows: shares } = await sql<{
    member_id: string;
    task_id: string | null;
    bytes: string;
    count: string;
  }>`
    select member_id, task_id, sum(bytes) as bytes, count(*) as count
    from (${storedRows(rows)}) stored
    group by member_id, task_id`.execute(db);
  return shares.map(({ member_id, task_id, bytes, count }) => ({
    memberId: member_id,
    taskId: task_id,
    bytes: Number(bytes),
    count: Number(count),
  }));
}

export function sizeOfLeavingRows<Tables, Table extends keyof Tables & string>(
  db: Kysely<Tables>,
  prune: StoredRowsPrune<Tables, Table>,
): Promise<StoredSize> {
  return sizeOf(db, leavingRows(prune));
}

interface DeletedRow {
  bytes: string | null;
  count: string;
}

function toSize({ bytes, count }: DeletedRow): StoredSize {
  return { bytes: Number(bytes), count: Number(count) };
}

async function deleteArchivedRows<Tables, Table extends keyof Tables & string>(
  db: Kysely<Tables>,
  { rows, limits, archivedBefore, onDeleted }: ArchivedRowsPrune<Tables, Table>,
): Promise<void> {
  const among = sql.join(
    tablesOf(rows).map(
      (table) =>
        sql`select task_id from ${sql.table(table)} where ${scopeOf(rows)}`,
    ),
    sql` union all `,
  );
  let hasMore = true;
  while (hasMore) {
    const deleted: StoredSize[] = [];
    hasMore = await db.transaction().execute(async (trx) => {
      if (!(await isPruneGranted(trx, limits.grant))) {
        return false;
      }
      const taskIds = await lockArchivedTasks(trx, {
        archivedBefore,
        among,
        limit: TASKS_PER_DELETE,
      });
      for (const table of taskIds.length === 0 ? [] : tablesOf(rows)) {
        const { rows: sizes } = await sql<DeletedRow>`
          with deleted as (
            delete from ${sql.table(table)} where ctid = any(array(
              select ctid from ${sql.table(table)}
              where ${scopeOf(rows)} and task_id = any(${textArray(taskIds)})
              limit ${ROWS_PER_DELETE}
            ))
            returning pg_column_size(${sql.ref(table)}.*) as bytes
          )
          select count(*) as count, sum(bytes) as bytes from deleted`.execute(
          trx,
        );
        deleted.push(...sizes.map(toSize));
      }
      return taskIds.length > 0;
    });
    deleted.forEach(onDeleted);
  }
}

async function newestLeaving<Tables, Table extends keyof Tables & string>(
  db: Kysely<Tables>,
  prune: StoredRowsPrune<Tables, Table>,
): Promise<RowPlace | null> {
  const { rows } = await sql<RowPlace>`
    select source, place::text as place, dated::text as dated
    from (${leavingRows(prune)}) leaving
    order by leaving.dated desc, leaving.source desc, leaving.place desc
    limit 1`.execute(db);
  return rows[0] ?? null;
}

export async function deleteLeavingRows<
  Tables,
  Table extends keyof Tables & string,
>(db: Kysely<Tables>, asked: StoredRowsDeletion<Tables, Table>): Promise<void> {
  const { archivedBefore, grant } = asked.limits;
  if (archivedBefore !== null) {
    await deleteArchivedRows(db, { ...asked, archivedBefore });
  }
  const prune = {
    ...asked,
    limits: { ...asked.limits, archivedBefore: null },
  };
  const newest = await newestLeaving(db, prune);
  if (newest === null) {
    return;
  }
  const tables = tablesOf(prune.rows);
  const deletes = tables.map(
    (table, index) => sql`
      ${sql.raw(`deleted_${index}`)} as (
        delete from ${sql.table(table)}
        where ctid = any(array(
          select place from batch where source = ${table}
        ))
        returning pg_column_size(${sql.ref(table)}.*) as bytes
      )`,
  );
  const sizes = tables.map(
    (_, index) => sql`select bytes from ${sql.raw(`deleted_${index}`)}`,
  );
  let deleted: StoredSize | null = null;
  while (deleted === null || deleted.count === ROWS_PER_DELETE) {
    deleted = await db.transaction().execute(async (trx) => {
      if (!(await isPruneGranted(trx, grant))) {
        return NOTHING_DELETED;
      }
      const { rows } = await sql<DeletedRow>`
        with batch as (${oldestRows(prune.rows, newest)}),
        ${sql.join(deletes)}
        select count(*) as count, sum(bytes) as bytes
        from (${sql.join(sizes, sql` union all `)}) sizes`.execute(trx);
      return rows.map(toSize).at(0) ?? NOTHING_DELETED;
    });
    asked.onDeleted(deleted);
  }
}
