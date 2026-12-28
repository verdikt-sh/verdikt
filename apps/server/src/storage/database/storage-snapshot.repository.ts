import { Inject, Injectable } from "@nestjs/common";

import type {
  StorageSnapshot,
  TakenSnapshot,
  SnapshotsSince,
  StorageSnapshotRepositoryPort,
} from "~/storage/database/storage-snapshot.repository.port";
import { STORAGE_DB, type StorageDb } from "~/storage/database/storage.tables";
import { STORED_KINDS } from "~/storage/domain/stored-kind";

@Injectable()
export class StorageSnapshotRepository implements StorageSnapshotRepositoryPort {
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
