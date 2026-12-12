import { Inject, Injectable } from "@nestjs/common";

import { STORAGE_DB, type StorageDb } from "~/storage/database/storage.tables";
import {
  STORED_KINDS,
  type StoredKindName,
  type StoredSize,
} from "~/storage/domain/stored-kind";

export interface StorageSnapshot extends StoredSize {
  day: string;
  kind: StoredKindName;
}

export interface TakenSnapshot extends StorageSnapshot {
  organizationId: string;
}

export interface SnapshotsSince {
  organizationId: string;
  day: string;
}

@Injectable()
export class StorageSnapshotRepository {
  public constructor(@Inject(STORAGE_DB) private readonly db: StorageDb) {}

  public async save({
    organizationId,
    day,
    kind,
    bytes,
    count,
  }: TakenSnapshot): Promise<void> {
    await this.db
      .insertInto("storage_snapshot")
      .values({
        org_id: organizationId,
        day,
        kind,
        bytes: String(bytes),
        count,
      })
      .onConflict((conflict) =>
        conflict
          .columns(["org_id", "day", "kind"])
          .doUpdateSet({ bytes: String(bytes), count }),
      )
      .execute();
  }

  public async since({
    organizationId,
    day,
  }: SnapshotsSince): Promise<StorageSnapshot[]> {
    const rows = await this.db
      .selectFrom("storage_snapshot")
      .select(["day", "kind", "bytes", "count"])
      .where("org_id", "=", organizationId)
      .where("day", ">=", day)
      .orderBy("day")
      .execute();
    return rows.flatMap((row) =>
      STORED_KINDS.filter((kind) => kind === row.kind).map((kind) => ({
        day: row.day,
        kind,
        bytes: Number(row.bytes),
        count: row.count,
      })),
    );
  }
}
