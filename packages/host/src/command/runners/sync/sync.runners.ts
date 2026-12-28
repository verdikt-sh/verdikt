import type { RunnersOf } from "@repo/host/command/command-plan";
import { SyncDismissRunner } from "@repo/host/command/runners/sync/sync-dismiss.runner";
import { SyncNowRunner } from "@repo/host/command/runners/sync/sync-now.runner";
import { SyncRetryRunner } from "@repo/host/command/runners/sync/sync-retry.runner";
import { SyncShowRunner } from "@repo/host/command/runners/sync/sync-show.runner";
import { SyncStatusRunner } from "@repo/host/command/runners/sync/sync-status.runner";
import { SyncUnsentRunner } from "@repo/host/command/runners/sync/sync-unsent.runner";

export const syncRunners: RunnersOf<"sync"> = {
  "sync status": new SyncStatusRunner(),
  "sync now": new SyncNowRunner(),
  "sync unsent": new SyncUnsentRunner(),
  "sync show": new SyncShowRunner(),
  "sync retry": new SyncRetryRunner(),
  "sync dismiss": new SyncDismissRunner(),
};
