import type { StorageStatusReadEvent } from "@repo/core/modules/insights/domain/insights/storage-status-read.event";

type StorageAlert = NonNullable<
  StorageStatusReadEvent["status"]["detail"]
>[number];

export interface StorageAlertWords {
  title: string;
  deadline: string | null;
  consequence: string;
}

export type SayStorageAlert = (alert: StorageAlert) => StorageAlertWords;

export const SAY_STORAGE_ALERT = Symbol("SAY_STORAGE_ALERT");
