import { VISIBILITY } from "@repo/db/synced-table/synced-table";
import {
  SYNCED_TABLE_NAMES,
  type SyncedTableName,
} from "@repo/server-contract/sync.contract";
import { type RawBuilder, type Selectable, sql } from "kysely";

import { textArray } from "~/libs/postgres/text-array";
import { taskLabelsOf } from "~/sync/database/label-write.repository";
import type { SyncedRow } from "~/sync/database/sync-row.mapper";
import type { ChangeWindow } from "~/sync/database/sync.repository.port";
import type { SyncTables, SyncTransaction } from "~/sync/database/sync.tables";

interface FoundChange {
  table: SyncedTableName;
  id: string;
  bytes: number;
}

interface ReachedWindow extends ChangeWindow {
  reached: number;
}

interface RowsWanted<Table extends SyncedTableName> {
  table: Table;
  page: readonly FoundChange[];
}

const SMALL = sql<number>`0`;

const LABEL_FRAME_BYTES = 120;

const LARGE_TEXT_BYTES: Record<SyncedTableName, RawBuilder<number>> = {
  task: sql`(
    select coalesce(sum(
      ${sql.lit(LABEL_FRAME_BYTES)} + octet_length(key)
      + octet_length(coalesce(value, '')) + octet_length(origin_kind)
      + octet_length(coalesce(origin_name, '')) + octet_length(set_by)
    ), 0)::integer
    from member_task_label where task_id = task.id
  )`,
  comment_thread: sql`octet_length(anchor_json)`,
  comment: sql`octet_length(body)`,
  document: SMALL,
  task_activity: SMALL,
  automation_copy: sql`octet_length(inputs) + octet_length(coalesce(launch_text, '')) + octet_length(coalesce(trigger, ''))`,
  label_name: SMALL,
};

const OWNER_ONLY: ReadonlySet<SyncedTableName> = new Set(["automation_copy"]);

function visibleTo(
  memberId: string,
  table: SyncedTableName,
): RawBuilder<boolean> {
  return OWNER_ONLY.has(table)
    ? sql`owner = ${memberId}`
    : sql`(owner = ${memberId} or visibility = ${VISIBILITY.ORGANIZATION})`;
}

export async function changesIn(
  trx: SyncTransaction,
  window: ReachedWindow,
): Promise<FoundChange[]> {
  const { organizationId, memberId, after, reached, limit } = window;
  const perTable = SYNCED_TABLE_NAMES.map(
    (table) => sql`(
      select ${sql.lit(table)} as "table", id, sync_seq,
        ${LARGE_TEXT_BYTES[table]} as bytes
      from ${sql.table(table)}
      where org_id = ${organizationId}
        and sync_seq > ${String(after)} and sync_seq <= ${String(reached)}
        and ${visibleTo(memberId, table)}
      order by sync_seq limit ${limit}
    )`,
  );
  const { rows } = await sql<FoundChange>`
    select "table", id, bytes
    from (${sql.join(perTable, sql` union all `)}) as change
    order by sync_seq limit ${limit}`.execute(trx);
  return rows;
}

export function withinBytes(
  changes: readonly FoundChange[],
  largestBytes: number,
): readonly FoundChange[] {
  let bytes = 0;
  const cut = changes.findIndex((change, index) => {
    bytes += change.bytes;
    return index > 0 && bytes > largestBytes;
  });
  return cut === -1 ? changes : changes.slice(0, cut);
}

async function rowsOf<Table extends SyncedTableName>(
  trx: SyncTransaction,
  { table, page }: RowsWanted<Table>,
): Promise<Selectable<SyncTables[Table]>[]> {
  const ids = page
    .filter((change) => change.table === table)
    .map(({ id }) => id);
  if (ids.length === 0) {
    return [];
  }
  const { rows } = await sql<Selectable<SyncTables[Table]>>`
    select * from ${sql.table(table)}
    where id = any(${textArray(ids)})`.execute(trx);
  return rows;
}

export async function changedRows(
  trx: SyncTransaction,
  page: readonly FoundChange[],
): Promise<SyncedRow[]> {
  const tasks = await rowsOf(trx, { table: "task", page });
  const labels = await taskLabelsOf(
    trx,
    tasks.map(({ id }) => id),
  );
  const names = await rowsOf(trx, { table: "label_name", page });
  const activities = await rowsOf(trx, { table: "task_activity", page });
  const threads = await rowsOf(trx, { table: "comment_thread", page });
  const comments = await rowsOf(trx, { table: "comment", page });
  const documents = await rowsOf(trx, { table: "document", page });
  const automations = await rowsOf(trx, { table: "automation_copy", page });
  return [
    ...tasks.map((row) => ({
      table: "task" as const,
      row,
      labels: labels.get(row.id) ?? [],
    })),
    ...names.map((row) => ({ table: "label_name" as const, row })),
    ...activities.map((row) => ({ table: "task_activity" as const, row })),
    ...threads.map((row) => ({ table: "comment_thread" as const, row })),
    ...comments.map((row) => ({ table: "comment" as const, row })),
    ...documents.map((row) => ({ table: "document" as const, row })),
    ...automations.map((row) => ({ table: "automation_copy" as const, row })),
  ];
}
