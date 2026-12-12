import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import {
  NOTIFICATION_DB,
  type NotificationDb,
} from "@repo/core/modules/notification/database/notification.tables";
import type { NotifiedStorageAlertRepositoryPort } from "@repo/core/modules/notification/database/notified-storage-alert/notified-storage-alert.repository.port";
import { NotifiedStorageAlertAggregate } from "@repo/core/modules/notification/domain/notified-storage-alert/notified-storage-alert.aggregate";
import { NotifiedStorageAlertMapper } from "@repo/core/modules/notification/mappers/notified-storage-alert.mapper";

@Injectable()
export class NotifiedStorageAlertRepository implements NotifiedStorageAlertRepositoryPort {
  readonly #mapper = new NotifiedStorageAlertMapper();

  public constructor(
    @Inject(NOTIFICATION_DB) private readonly db: NotificationDb,
  ) {}

  public async findAll(): Promise<NotifiedStorageAlertAggregate[]> {
    const rows = await this.db
      .selectFrom("notified_storage_alert")
      .selectAll()
      .orderBy("org_id", "asc")
      .orderBy("subject", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    id: AggregateID,
  ): Promise<NotifiedStorageAlertAggregate | null> {
    const { orgId, subject } = NotifiedStorageAlertAggregate.keyOf(id);
    const row = await this.db
      .selectFrom("notified_storage_alert")
      .selectAll()
      .where("org_id", "=", orgId)
      .where("subject", "=", subject)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async ofOrganisation(
    orgId: string,
  ): Promise<NotifiedStorageAlertAggregate[]> {
    const rows = await this.db
      .selectFrom("notified_storage_alert")
      .selectAll()
      .where("org_id", "=", orgId)
      .orderBy("subject", "asc")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async save(
    alerts:
      | NotifiedStorageAlertAggregate
      | readonly NotifiedStorageAlertAggregate[],
  ): Promise<void> {
    const rows = (
      alerts instanceof NotifiedStorageAlertAggregate ? [alerts] : alerts
    ).map((alert) => this.#mapper.toPersistence(alert));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("notified_storage_alert")
        .values(rows)
        .onConflict((conflict) =>
          conflict.columns(["org_id", "subject"]).doUpdateSet((excluded) => ({
            since: excluded.ref("excluded.since"),
          })),
        )
        .execute();
    });
  }

  public async delete(alert: NotifiedStorageAlertAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("notified_storage_alert")
          .where("org_id", "=", alert.orgId)
          .where("subject", "=", alert.subject)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
