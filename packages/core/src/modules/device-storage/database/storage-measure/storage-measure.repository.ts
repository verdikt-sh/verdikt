import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  DEVICE_STORAGE_DB,
  type DeviceStorageDb,
} from "@repo/core/modules/device-storage/database/device-storage.tables";
import type { StorageMeasureRepositoryPort } from "@repo/core/modules/device-storage/database/storage-measure/storage-measure.repository.port";
import type { DeviceKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import {
  ITEMS_SUBJECT,
  StorageMeasureAggregate,
} from "@repo/core/modules/device-storage/domain/storage-measure/storage-measure.aggregate";
import { StorageMeasureMapper } from "@repo/core/modules/device-storage/mappers/storage-measure.mapper";

@Injectable()
export class StorageMeasureRepository implements StorageMeasureRepositoryPort {
  readonly #mapper = new StorageMeasureMapper();

  public constructor(
    @Inject(DEVICE_STORAGE_DB) private readonly db: DeviceStorageDb,
  ) {}

  public async findAll(): Promise<StorageMeasureAggregate[]> {
    const rows = await this.db
      .selectFrom("storage_measure")
      .selectAll()
      .orderBy("subject", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findSizes(): Promise<StorageMeasureAggregate[]> {
    const rows = await this.db
      .selectFrom("storage_measure")
      .selectAll()
      .where("subject", "not like", `${ITEMS_SUBJECT}%`)
      .orderBy("subject", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public findItems(kind: DeviceKind): Promise<StorageMeasureAggregate | null> {
    return this.getById(`${ITEMS_SUBJECT}${kind}`);
  }

  public async getById(
    id: AggregateID,
  ): Promise<StorageMeasureAggregate | null> {
    const row = await this.db
      .selectFrom("storage_measure")
      .selectAll()
      .where("subject", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    kept: StorageMeasureAggregate | readonly StorageMeasureAggregate[],
  ): Promise<void> {
    const rows = (kept instanceof StorageMeasureAggregate ? [kept] : kept).map(
      (measure) => this.#mapper.toPersistence(measure),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("storage_measure")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("subject").doUpdateSet((excluded) => ({
            value_json: excluded.ref("excluded.value_json"),
            updated_at: excluded.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(measure: StorageMeasureAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("storage_measure")
          .where("subject", "=", measure.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
