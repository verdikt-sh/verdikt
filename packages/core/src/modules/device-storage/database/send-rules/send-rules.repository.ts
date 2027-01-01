import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  DEVICE_STORAGE_DB,
  type DeviceStorageDb,
} from "@repo/core/modules/device-storage/database/device-storage.tables";
import type { SendRulesRepositoryPort } from "@repo/core/modules/device-storage/database/send-rules/send-rules.repository.port";
import { SendRulesAggregate } from "@repo/core/modules/device-storage/domain/send-rules/send-rules.aggregate";
import { SendRulesMapper } from "@repo/core/modules/device-storage/mappers/send-rules.mapper";

@Injectable()
export class SendRulesRepository implements SendRulesRepositoryPort {
  readonly #mapper = new SendRulesMapper();

  public constructor(
    @Inject(DEVICE_STORAGE_DB) private readonly db: DeviceStorageDb,
  ) {}

  public async findAll(): Promise<SendRulesAggregate[]> {
    const rows = await this.db
      .selectFrom("send_rules")
      .selectAll()
      .orderBy("org_id", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<SendRulesAggregate | null> {
    const row = await this.db
      .selectFrom("send_rules")
      .selectAll()
      .where("org_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    kept: SendRulesAggregate | readonly SendRulesAggregate[],
  ): Promise<void> {
    const rows = (kept instanceof SendRulesAggregate ? [kept] : kept).map(
      (rules) => this.#mapper.toPersistence(rules),
    );
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("send_rules")
        .values(rows)
        .onConflict((conflict) =>
          conflict.column("org_id").doUpdateSet((excluded) => ({
            rules_json: excluded.ref("excluded.rules_json"),
            revision: excluded.ref("excluded.revision"),
            updated_at: excluded.ref("excluded.updated_at"),
          })),
        )
        .execute();
    });
  }

  public async delete(rules: SendRulesAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("send_rules")
          .where("org_id", "=", rules.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }

  public async forget(orgId: string): Promise<void> {
    await this.db
      .deleteFrom("send_rules")
      .where("org_id", "=", orgId)
      .execute();
  }
}
