import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { NotifiedStorageAlertAggregate } from "@repo/core/modules/notification/domain/notified-storage-alert/notified-storage-alert.aggregate";
import type { NotifiedStorageAlertTable } from "@repo/db/sqlite/tables/notified-storage-alert.table";
import type { Insertable, Selectable } from "kysely";

export class NotifiedStorageAlertMapper implements PersistenceMapper<
  NotifiedStorageAlertAggregate,
  NotifiedStorageAlertTable
> {
  public toDomain(
    row: Selectable<NotifiedStorageAlertTable>,
  ): NotifiedStorageAlertAggregate {
    return NotifiedStorageAlertAggregate.of({
      orgId: row.org_id,
      subject: row.subject,
      since: row.since,
    });
  }

  public toPersistence(
    alert: NotifiedStorageAlertAggregate,
  ): Insertable<NotifiedStorageAlertTable> {
    return {
      org_id: alert.orgId,
      subject: alert.subject,
      since: alert.since,
    };
  }
}
