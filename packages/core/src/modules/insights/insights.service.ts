import { Injectable } from "@nestjs/common";
import {
  StorageStatusService,
  type WatchedStorageStatus,
  type WatchStorageStatusInput,
  type WatchStorageStatusOptions,
} from "@repo/core/modules/insights/services/storage-status/storage-status.service";

@Injectable()
export class InsightsService {
  public constructor(private readonly storageStatuses: StorageStatusService) {}

  public watchStorageStatus(
    input: WatchStorageStatusInput,
    options: WatchStorageStatusOptions,
  ): AsyncGenerator<WatchedStorageStatus> {
    return this.storageStatuses.watch(input, options);
  }
}
