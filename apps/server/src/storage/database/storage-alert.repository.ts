import { Inject, Injectable } from "@nestjs/common";

import { STORAGE_DB, type StorageDb } from "~/storage/database/storage.tables";
import {
  ALERT_SUBJECTS,
  type AlertSubject,
  type MovedAlerts,
} from "~/storage/domain/storage-alert/storage-alert";

export interface OpenStorageAlert {
  subject: AlertSubject;
  since: Date;
}

export interface AlertsToMove extends MovedAlerts {
  organizationId: string;
  at: Date;
}

@Injectable()
export class StorageAlertRepository {
  public constructor(@Inject(STORAGE_DB) private readonly db: StorageDb) {}

  public async open(organizationId: string): Promise<OpenStorageAlert[]> {
    const rows = await this.db
      .selectFrom("storage_alert")
      .select(["subject", "since"])
      .where("org_id", "=", organizationId)
      .orderBy("since", "asc")
      .orderBy("subject", "asc")
      .execute();
    return rows.flatMap(({ subject, since }) =>
      ALERT_SUBJECTS.filter((known) => known === subject).map((known) => ({
        subject: known,
        since,
      })),
    );
  }

  public async move({
    organizationId,
    opened,
    closed,
    at,
  }: AlertsToMove): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      if (closed.length > 0) {
        await trx
          .deleteFrom("storage_alert")
          .where("org_id", "=", organizationId)
          .where("subject", "in", closed)
          .execute();
      }
      if (opened.length > 0) {
        await trx
          .insertInto("storage_alert")
          .values(
            opened.map((subject) => ({
              org_id: organizationId,
              subject,
              since: at,
            })),
          )
          .onConflict((conflict) => conflict.doNothing())
          .execute();
      }
    });
  }
}
