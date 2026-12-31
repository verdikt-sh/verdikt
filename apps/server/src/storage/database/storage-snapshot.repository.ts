import { Inject, Injectable } from "@nestjs/common";

import type {
  StorageSnapshot,
  TakenSnapshot,
  SnapshotsSince,
  StorageSnapshotRepositoryPort,
} from "~/storage/database/storage-snapshot.repository.port";
import { STORAGE_DB, type StorageDb } from "~/storage/database/storage.tables";
import { MEASURED_KINDS } from "~/storage/domain/stored-kind";

const COLUMNS = ["day", "kind", "bytes", "count", "held_bytes"] as const;

function toSnapshots(row: {
  day: string;
  kind: string;
  bytes: string;
  count: number;
  held_bytes: string | null;
}): StorageSnapshot[] {
  return MEASURED_KINDS.filter((kind) => kind === row.kind).map((kind) => ({
    day: row.day,
    kind,
    bytes: Number(row.bytes),
    count: row.count,
    heldBytes: row.held_bytes === null ? null : Number(row.held_bytes),
  }));
}

@Injectable()
export class StorageSnapshotRepository implements StorageSnapshotRepositoryPort {
  public constructor(@Inject(STORAGE_DB) private readonly db: StorageDb) {}

  public async save({
    organizationId,
    day,
    kind,
    bytes,
    count,
    heldBytes,
  }: TakenSnapshot): Promise<void> {
    const size = {
      bytes: String(bytes),
      count,
      held_bytes: heldBytes === null ? null : String(heldBytes),
    };
    await this.db
      .insertInto("storage_snapshot")
      .values({
        org_id: organizationId,
        day,
        kind,
        ...size,
      })
      .onConflict((conflict) =>
        conflict.columns(["org_id", "day", "kind"]).doUpdateSet(size),
      )
      .execute();
  }

  public async since({
    organizationId,
    day,
  }: SnapshotsSince): Promise<StorageSnapshot[]> {
    const rows = await this.db
      .selectFrom("storage_snapshot")
      .select(COLUMNS)
      .where("org_id", "=", organizationId)
      .where("day", ">=", day)
      .orderBy("day")
      .execute();
    return rows.flatMap(toSnapshots);
  }
}
