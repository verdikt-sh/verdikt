import type { AlertSubject } from "~/storage/domain/storage-alert/storage-alert";
import type { WhenFull } from "~/storage/domain/storage-policy";

interface StorageAlertDetail {
  subject: AlertSubject;
  bytes: number;
  limit: number;
  percent: number;
  perMonth: number | null;
  fullInDays: number | null;
  since: Date;
  whenFull: WhenFull;
}

interface PendingDeletion {
  subject: AlertSubject;
  bytes: number;
  effectiveAt: Date;
}

export interface GetStorageStatusResponseDto {
  runningOut: boolean;
  since: Date | null;
  detail: StorageAlertDetail[] | null;
  pending: PendingDeletion[];
}
