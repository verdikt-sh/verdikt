import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { NotifiedStorageAlertAggregate } from "@repo/core/modules/notification/domain/notified-storage-alert/notified-storage-alert.aggregate";

export const NOTIFIED_STORAGE_ALERT_REPOSITORY = Symbol(
  "NOTIFIED_STORAGE_ALERT_REPOSITORY",
);

export interface NotifiedStorageAlertRepositoryPort extends RepositoryPort<NotifiedStorageAlertAggregate> {
  ofOrganisation(orgId: string): Promise<NotifiedStorageAlertAggregate[]>;
}
