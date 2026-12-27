import type { ExpressionBuilder } from "kysely";

import type {
  StoredTaskLabel,
  SyncedLabels,
  SyncedUpsert,
} from "~/sync/database/sync-row.mapper";
import type { SyncTables, SyncTransaction } from "~/sync/database/sync.tables";

const UNNUMBERED = "0";

const BY_HAND = "hand";

const LABELS_PER_STATEMENT = 1000;

function batched<Item>(items: readonly Item[]): Item[][] {
  return Array.from(
    { length: Math.ceil(items.length / LABELS_PER_STATEMENT) },
    (_, index) =>
      items.slice(
        index * LABELS_PER_STATEMENT,
        (index + 1) * LABELS_PER_STATEMENT,
      ),
  );
}

type LabelRows = Pick<SyncTables, "member_task_label">;

type LabelOverwrite = LabelRows & { excluded: LabelRows["member_task_label"] };

function writtenByHandOrItself(
  where: ExpressionBuilder<LabelOverwrite, "excluded" | "member_task_label">,
) {
  return where.or([
    where("excluded.origin_kind", "=", BY_HAND),
    where.and([
      where(
        "member_task_label.origin_kind",
        "=",
        where.ref("excluded.origin_kind"),
      ),
      where(
        "member_task_label.origin_name",
        "is not distinct from",
        where.ref("excluded.origin_name"),
      ),
      where("member_task_label.set_by", "=", where.ref("excluded.set_by")),
    ]),
  ]);
}

export async function saveTaskLabels(
  trx: SyncTransaction,
  { key, set, remove }: SyncedLabels,
): Promise<boolean> {
  const task = await trx
    .selectFrom("task")
    .select("id")
    .where("id", "=", key.id)
    .where("deleted_at", "is", null)
    .forUpdate()
    .executeTakeFirst();
  if (task === undefined) {
    return false;
  }
  for (const keys of batched(remove)) {
    await trx
      .deleteFrom("member_task_label")
      .where("task_id", "=", key.id)
      .where("key", "in", keys)
      .execute();
  }
  for (const labels of batched(set)) {
    await trx
      .insertInto("member_task_label")
      .values(labels)
      .onConflict((conflict) =>
        conflict
          .columns(["task_id", "key"])
          .doUpdateSet((row) => ({
            value: row.ref("excluded.value"),
            origin_kind: row.ref("excluded.origin_kind"),
            origin_name: row.ref("excluded.origin_name"),
            set_by: row.ref("excluded.set_by"),
            set_at: row.ref("excluded.set_at"),
          }))
          .where(writtenByHandOrItself),
      )
      .execute();
  }
  return true;
}

export async function forgetTaskLabels(
  trx: SyncTransaction,
  taskId: string,
): Promise<void> {
  await trx
    .deleteFrom("member_task_label")
    .where("task_id", "=", taskId)
    .execute();
}

export async function taskLabelsOf(
  trx: SyncTransaction,
  taskIds: readonly string[],
): Promise<ReadonlyMap<string, StoredTaskLabel[]>> {
  if (taskIds.length === 0) {
    return new Map();
  }
  const rows = await trx
    .selectFrom("member_task_label")
    .selectAll()
    .where("task_id", "in", taskIds)
    .orderBy("key")
    .execute();
  return Map.groupBy(rows, (row) => row.task_id);
}

export async function saveLabelName(
  trx: SyncTransaction,
  { key, fields }: Extract<SyncedUpsert, { table: "label_name" }>,
): Promise<boolean> {
  const saved = await trx
    .insertInto("label_name")
    .values({ ...key, ...fields, sync_seq: UNNUMBERED })
    .onConflict((conflict) =>
      conflict
        .column("id")
        .doUpdateSet(fields)
        .whereRef("label_name.org_id", "=", "excluded.org_id"),
    )
    .returning("id")
    .execute();
  return saved.length > 0;
}
