import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  DEVICE_STORAGE_DB,
  type DeviceStorageDb,
} from "@repo/core/modules/device-storage/database/device-storage.tables";
import type { SendingStateRepositoryPort } from "@repo/core/modules/device-storage/database/sending-state/sending-state.repository.port";
import { SendingStateAggregate } from "@repo/core/modules/device-storage/domain/sending-state/sending-state.aggregate";
import { SendingStateMapper } from "@repo/core/modules/device-storage/mappers/sending-state.mapper";

@Injectable()
export class SendingStateRepository implements SendingStateRepositoryPort {
  readonly #mapper = new SendingStateMapper();

  public constructor(
    @Inject(DEVICE_STORAGE_DB) private readonly db: DeviceStorageDb,
  ) {}

  public async findAll(): Promise<SendingStateAggregate[]> {
    const rows = await this.db
      .selectFrom("sending_state")
      .selectAll()
      .orderBy("org_id", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<SendingStateAggregate | null> {
    const row = await this.db
      .selectFrom("sending_state")
      .selectAll()
      .where("org_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    kept: SendingStateAggregate | readonly SendingStateAggregate[],
  ): Promise<void> {
    const rows = (kept instanceof SendingStateAggregate ? [kept] : kept).map(
      (state) => this.#mapper.toPersistence(state),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("sending_state")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("org_id").doUpdateSet((excluded) => ({
            member_id: excluded.ref("excluded.member_id"),
            kinds_json: excluded.ref("excluded.kinds_json"),
            updated_at: excluded.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(state: SendingStateAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("sending_state")
          .where("org_id", "=", state.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
