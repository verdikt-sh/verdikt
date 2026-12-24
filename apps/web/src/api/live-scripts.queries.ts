import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { useLiveScriptActions } from "~/hooks/use-live-scripts";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";

type Store = ReturnType<typeof useLiveScriptActions>;

async function follow(store: Store, signal: AbortSignal): Promise<void> {
  const batches = await orpc.script.watchLive.call(undefined, { signal });
  for await (const { scripts } of batches) {
    store.replace(scripts);
  }
}

export function useLiveScriptsFeed(): void {
  const queryClient = useQueryClient();
  const store = useLiveScriptActions();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "running scripts",
      signal: stop.signal,
      follow: (signal) => follow(store, signal),
      rereads: taskListQuery().queryKey,
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient, store]);
}
