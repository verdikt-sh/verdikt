import type { Reach } from "./e2e-reach-names.mts";
import { SCREENS } from "./e2e-reach-screens.mts";
import { SERVICES } from "./e2e-reach-services.mts";

export const NAMED_AFTER = [
  "apps/web/src/api/",
  "apps/web/src/components/",
  "apps/web/src/hooks/",
  "apps/web/src/lib/",
  "packages/db/src/postgres/tables/",
  "packages/db/src/sqlite/tables/",
  "packages/db/src/synced/tables/",
  "packages/host/src/rpc/",
  "packages/sdk/src/",
];

export const REACHES: readonly Reach[] = [...SCREENS, ...SERVICES];

export const WHOLE_SUITE_ONLY: Readonly<Record<string, string>> = {
  "machine-clipboard": "it tests a helper of the e2e runs, which selects it",
  "packaged-layout": "it is skipped outside the packaged app",
  "third-party-notices": "it is skipped outside the packaged app",
};

export const TIMED_ONLY = ["session-switch"];

export const CORE = [
  "first-launch",
  "opening",
  "new-task",
  "session-status",
  "terminal",
  "turn-off-on",
  "quit-confirm",
  "scripts",
  "reader-find",
  "comment-store",
  "archive",
  "restore-task",
  "settings",
  "server-connect",
  "sync-upload",
  "sync-pull",
  "server-live-join",
  "join",
  "server-live-team",
  "test-isolation",
];
