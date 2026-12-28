import type { StorageLimits } from "~/storage/domain/storage-policy";

export interface RowPrune {
  limits: StorageLimits;
  now: Date;
}
