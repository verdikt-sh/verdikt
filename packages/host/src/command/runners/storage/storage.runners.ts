import type { RunnersOf } from "@repo/host/command/command-plan";
import { StorageKeepRunner } from "@repo/host/command/runners/storage/storage-keep.runner";
import { StorageStatusRunner } from "@repo/host/command/runners/storage/storage-status.runner";

export const storageRunners: RunnersOf<"storage"> = {
  "storage keep": new StorageKeepRunner(),
  "storage status": new StorageStatusRunner(),
};
