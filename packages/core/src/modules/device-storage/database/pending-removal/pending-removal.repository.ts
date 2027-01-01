import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  DEVICE_STORAGE_DB,
  type DeviceStorageDb,
} from "@repo/core/modules/device-storage/database/device-storage.tables";
import type { PendingRemovalRepositoryPort } from "@repo/core/modules/device-storage/database/pending-removal/pending-removal.repository.port";
import { PendingRemovalAggregate } from "@repo/core/modules/device-storage/domain/pending-removal/pending-removal.aggregate";
import { PendingRemovalMapper } from "@repo/core/modules/device-storage/mappers/pending-removal.mapper";

@Injectable()
export class PendingRemovalRepository implements PendingRemovalRepositoryPort {
  readonly #mapper = new PendingRemovalMapper();

  public constructor(
    @Inject(DEVICE_STORAGE_DB) private readonly db: DeviceStorageDb,
  ) {}

  public async findAll(): Promise<PendingRemovalAggregate[]> {
    const rows = await this.db
      .selectFrom("storage_pending_removal")
      .selectAll()
      .orderBy("leaves_at", "asc")
      .orderBy("id", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    id: AggregateID,
  ): Promise<PendingRemovalAggregate | null> {
    const row = await this.db
      .selectFrom("storage_pending_removal")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    removals: PendingRemovalAggregate | readonly PendingRemovalAggregate[],
  ): Promise<void> {
    const rows = (
      removals instanceof PendingRemovalAggregate ? [removals] : removals
    ).map((removal) => this.#mapper.toPersistence(removal));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("storage_pending_removal")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("id").doUpdateSet((excluded) => ({
            content_json: excluded.ref("excluded.content_json"),
            leaves_at: excluded.ref("excluded.leaves_at"),
            waited_ms: excluded.ref("excluded.waited_ms"),
            created_at: excluded.ref("excluded.created_at"),
            updated_at: excluded.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async addWaited(ms: number): Promise<void> {
    await this.db
      .updateTable("storage_pending_removal")
      .set((row) => ({ waited_ms: row("waited_ms", "+", ms) }))
      .execute();
  }

  public async delete(removal: PendingRemovalAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("storage_pending_removal")
          .where("id", "=", removal.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
