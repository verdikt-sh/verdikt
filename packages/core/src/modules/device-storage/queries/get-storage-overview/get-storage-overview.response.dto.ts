import type { StorageOverview } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";

export interface GetStorageOverviewResponseDto extends StorageOverview {
  isLimitReached: boolean;
  isLimitStuck: boolean;
}
