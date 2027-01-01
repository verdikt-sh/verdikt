import { Inject, Injectable } from "@nestjs/common";
import {
  STORAGE_MEASURE_REPOSITORY,
  type StorageMeasureRepositoryPort,
} from "@repo/core/modules/device-storage/database/storage-measure/storage-measure.repository.port";
import type { DeviceKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type { ListedItem } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { StorageMeasureAggregate } from "@repo/core/modules/device-storage/domain/storage-measure/storage-measure.aggregate";
import type { MeasuredValue } from "@repo/core/modules/device-storage/domain/storage-measure/storage-measure.types";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export interface LastItems {
  items: ListedItem[];
  at: number;
}

@Injectable()
export class LastMeasuresService {
  public constructor(
    @Inject(STORAGE_MEASURE_REPOSITORY)
    private readonly measures: StorageMeasureRepositoryPort,
    private readonly logger: LoggingService,
  ) {}

  public async sizes(): Promise<StorageMeasureAggregate[]> {
    try {
      return await this.measures.findSizes();
    } catch (error) {
      this.logger.warn("the last measures of the storage could not be read", {
        err: error,
      });
      return [];
    }
  }

  public async itemsOf(kind: DeviceKind): Promise<LastItems | null> {
    try {
      const last = await this.measures.findItems(kind);
      return last?.value.type === "items"
        ? { items: last.value.items, at: last.measuredAt }
        : null;
    } catch (error) {
      this.logger.warn("the last measures of the storage could not be read", {
        err: error,
      });
      return null;
    }
  }

  public async keep(value: MeasuredValue, at: Date): Promise<void> {
    try {
      await this.measures.save(StorageMeasureAggregate.of(value, at));
    } catch (error) {
      this.logger.warn("a measure of the storage could not be kept", {
        err: error,
      });
    }
  }
}
