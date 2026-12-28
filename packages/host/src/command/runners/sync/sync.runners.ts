import type { RunnersOf } from "@repo/host/command/command-plan";
import { SyncNowRunner } from "@repo/host/command/runners/sync/sync-now.runner";
import { SyncStatusRunner } from "@repo/host/command/runners/sync/sync-status.runner";

export const syncRunners: RunnersOf<"sync"> = {
  "sync status": new SyncStatusRunner(),
  "sync now": new SyncNowRunner(),
};
