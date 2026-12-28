import type { ServerUpdates } from "@repo/sdk";

import { orpc } from "~/lib/host";

const SERVER_UPDATES_STALE_MS = 10 * 60 * 1000;
const SERVER_UPDATING_REREAD_MS = 3000;
const SERVER_UPDATE_LATE_REREAD_MS = 30_000;

function serverUpdatesReread(read: ServerUpdates | undefined): number | false {
  const phases = (read?.updates ?? []).map(({ progress }) => progress?.phase);
  if (phases.some((phase) => phase === "updating" || phase === "migrating")) {
    return SERVER_UPDATING_REREAD_MS;
  }
  return phases.includes("late") ? SERVER_UPDATE_LATE_REREAD_MS : false;
}

export function serverUpdatesQuery() {
  return orpc.serverUpdate.list.queryOptions({
    staleTime: SERVER_UPDATES_STALE_MS,
    retry: false,
    refetchInterval: ({ state }) => serverUpdatesReread(state.data),
  });
}
