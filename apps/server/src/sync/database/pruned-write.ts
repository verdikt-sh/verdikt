import {
  PRUNED_ANCHOR,
  type SyncedUpsert,
} from "~/sync/database/sync-row.mapper";

interface DocumentWrite {
  hash: string;
  updatedAt: Date;
}

interface DocumentRow {
  hash: string;
  prunedThrough: Date | null;
}

export type PrunableUpsert = Exclude<
  SyncedUpsert,
  { table: "task" | "task_activity" | "automation_copy" | "label_name" }
>;

interface Pruned {
  now: Date;
  prunedThrough: Date | null;
}

export function staysPruned(write: DocumentWrite, row: DocumentRow): boolean {
  return (
    row.prunedThrough !== null &&
    (write.hash === row.hash || write.updatedAt <= row.prunedThrough)
  );
}

export function upsertPruned(
  upsert: PrunableUpsert,
  { now, prunedThrough }: Pruned,
): PrunableUpsert {
  const { deleted_at, updated_at } = upsert.fields;
  const pushedAt = updated_at.getTime();
  const pruned = {
    deleted_at: deleted_at ?? now,
    pruned_through: new Date(Math.max(pushedAt, prunedThrough?.getTime() ?? 0)),
    updated_at: new Date(Math.max(now.getTime(), pushedAt + 1)),
  };
  switch (upsert.table) {
    case "document":
      return { ...upsert, fields: { ...upsert.fields, ...pruned } };
    case "comment_thread":
      return {
        ...upsert,
        fields: { ...upsert.fields, ...pruned, anchor_json: PRUNED_ANCHOR },
      };
    case "comment":
      return {
        ...upsert,
        fields: { ...upsert.fields, ...pruned, body: "", written_with: null },
      };
    default:
      throw new TypeError("No pruned write for an unknown table", {
        cause: upsert satisfies never,
      });
  }
}
