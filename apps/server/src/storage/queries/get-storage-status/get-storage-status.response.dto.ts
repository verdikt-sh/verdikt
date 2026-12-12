import type { AlertSubject } from "~/storage/domain/storage-alert/storage-alert";

interface StorageAlertDetail {
  subject: AlertSubject;
  bytes: number;
  limit: number;
  percent: number;
  perMonth: number | null;
  fullInDays: number | null;
  since: Date;
}

export interface GetStorageStatusResponseDto {
  runningOut: boolean;
  since: Date | null;
  detail: StorageAlertDetail[] | null;
}
