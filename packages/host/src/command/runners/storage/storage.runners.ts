import { fromCard } from "@repo/host/command/card-runner";
import type { RunnersOf } from "@repo/host/command/command-plan";
import { StorageBringBackRunner } from "@repo/host/command/runners/storage/storage-bring-back.runner";
import { StorageCancelRunner } from "@repo/host/command/runners/storage/storage-cancel.runner";
import { StorageFreeRunner } from "@repo/host/command/runners/storage/storage-free.runner";
import { StorageItemsRunner } from "@repo/host/command/runners/storage/storage-items.runner";
import { StorageKeepRunner } from "@repo/host/command/runners/storage/storage-keep.runner";
import { StorageLimitRunner } from "@repo/host/command/runners/storage/storage-limit.runner";
import { StorageListRunner } from "@repo/host/command/runners/storage/storage-list.runner";
import { StorageMovesRunner } from "@repo/host/command/runners/storage/storage-moves.runner";
import { StoragePendingRunner } from "@repo/host/command/runners/storage/storage-pending.runner";
import { StoragePoliciesRunner } from "@repo/host/command/runners/storage/storage-policies.runner";
import { StorageRemoveRunner } from "@repo/host/command/runners/storage/storage-remove.runner";
import { StorageRequireRunner } from "@repo/host/command/runners/storage/storage-require.runner";
import { StorageSendsRunner } from "@repo/host/command/runners/storage/storage-sends.runner";
import { StorageSetRunner } from "@repo/host/command/runners/storage/storage-set.runner";
import { StorageSettingsRunner } from "@repo/host/command/runners/storage/storage-settings.runner";
import { StorageStatusRunner } from "@repo/host/command/runners/storage/storage-status.runner";
import { StorageUndoRunner } from "@repo/host/command/runners/storage/storage-undo.runner";

export const storageRunners: RunnersOf<"storage"> = {
  "storage bring-back": new StorageBringBackRunner(),
  "storage cancel": new StorageCancelRunner(),
  "storage free": new StorageFreeRunner(),
  "storage items": new StorageItemsRunner(),
  "storage keep": new StorageKeepRunner(),
  "storage limit": new StorageLimitRunner(),
  "storage list": new StorageListRunner(),
  "storage moves": new StorageMovesRunner(),
  "storage pending": new StoragePendingRunner(),
  "storage remove": new StorageRemoveRunner(),
  "storage require": new StorageRequireRunner(),
  "storage policies": new StoragePoliciesRunner(),
  "storage sends": new StorageSendsRunner(),
  "storage set": new StorageSetRunner(),
  "storage settings": new StorageSettingsRunner(),
  "storage status": new StorageStatusRunner(),
  "storage undo": new StorageUndoRunner(),
  "storage clear": fromCard("storage clear"),
};
