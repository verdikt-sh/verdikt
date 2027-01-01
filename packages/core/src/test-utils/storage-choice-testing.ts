import type { INestApplicationContext } from "@nestjs/common";
import type { DeviceKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type { DeviceStoredKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import type {
  KeepRules,
  StorageChoicesChange,
} from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";

export async function changeStorageChoices(
  app: INestApplicationContext,
  changes: readonly StorageChoicesChange[],
): Promise<void> {
  for (const change of changes) {
    await app.get(StorageChoicesService).change(change);
  }
}

export function keepByDefault(keep: Partial<KeepRules>): StorageChoicesChange {
  return { type: "choose", scope: "default", keep, send: {} };
}

export function measureStorage(app: INestApplicationContext): Promise<void> {
  return app.get(StorageOverviewService).measure();
}

export function storedKind(
  app: INestApplicationContext,
  name: DeviceKind,
): DeviceStoredKind {
  const kind = app
    .get(StoredKindsService)
    .all()
    .find((one) => one.name === name);
  if (kind === undefined) {
    throw new Error(`the kind ${name} is not registered`);
  }
  return kind;
}
