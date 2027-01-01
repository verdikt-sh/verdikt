import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { DeviceKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type { StorageMeasureAggregate } from "@repo/core/modules/device-storage/domain/storage-measure/storage-measure.aggregate";

export const STORAGE_MEASURE_REPOSITORY = Symbol("STORAGE_MEASURE_REPOSITORY");

export interface StorageMeasureRepositoryPort extends RepositoryPort<StorageMeasureAggregate> {
  findSizes(): Promise<StorageMeasureAggregate[]>;
  findItems(kind: DeviceKind): Promise<StorageMeasureAggregate | null>;
}
