import type { DeviceKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type {
  ListedItem,
  MeasuredSize,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";

export type MeasuredValue =
  | { type: "kind"; kind: DeviceKind; size: MeasuredSize }
  | { type: "agent"; agent: string; path: string; bytes: number }
  | { type: "items"; kind: DeviceKind; items: ListedItem[] };
