import type {
  AlertSubject,
  MovedAlerts,
} from "~/storage/domain/storage-alert/storage-alert";

export const STORAGE_ALERT_REPOSITORY = Symbol("STORAGE_ALERT_REPOSITORY");

export interface OpenStorageAlert {
  subject: AlertSubject;
  since: Date;
}

export interface AlertsToMove extends MovedAlerts {
  organizationId: string;
  at: Date;
}

export interface StorageAlertRepositoryPort {
  open(organizationId: string): Promise<OpenStorageAlert[]>;
  move(alerts: AlertsToMove): Promise<void>;
}
