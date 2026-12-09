import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { SYNC_TABLES } from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import type { SyncTable } from "@repo/core/modules/server/adapters/server-api/server-api.port";

interface PulledChange {
  seq: number;
  table: string;
}

function isKnown(
  change: PulledChange,
  logger: Pick<LoggerPort, "warn">,
): change is PulledChange & { table: SyncTable } {
  if (SYNC_TABLES.some((table) => table === change.table)) {
    return true;
  }
  logger.warn(
    "the server sent a change of a table this app does not know, so it is left out",
    { seq: change.seq, table: change.table },
  );
  return false;
}

export function knownChangesOf<Change extends PulledChange>(
  changes: readonly Change[],
  logger: Pick<LoggerPort, "warn">,
): (Change & { table: SyncTable })[] {
  return changes.filter((change) => isKnown(change, logger));
}
