import type { ServerUpdateRead } from "@repo/sdk";

import { orpc } from "~/lib/host";

const SERVER_UPDATE_STALE_MS = 10 * 60 * 1000;
const SERVER_UPDATING_REREAD_MS = 3000;
const SERVER_UPDATE_LATE_REREAD_MS = 30_000;
const SERVER_UPDATE_UNKNOWN_REREAD_MS = 60_000;

export function serverUpdateReread(
  read: ServerUpdateRead | undefined,
): number | false {
  const progress = read?.progress ?? null;
  if (progress?.isWatched === true) {
    return progress.phase === "late"
      ? SERVER_UPDATE_LATE_REREAD_MS
      : SERVER_UPDATING_REREAD_MS;
  }
  return read?.way === "unknown" && progress === null
    ? SERVER_UPDATE_UNKNOWN_REREAD_MS
    : false;
}

export function serverUpdateQuery(orgId: string) {
  return orpc.serverUpdate.read.queryOptions({
    input: { orgId },
    staleTime: SERVER_UPDATE_STALE_MS,
    retry: false,
    refetchInterval: ({ state }) => serverUpdateReread(state.data),
  });
}
