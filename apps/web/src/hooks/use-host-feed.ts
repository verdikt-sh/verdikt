import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";

interface HostFeed {
  name: string;
  follow: (signal: AbortSignal) => Promise<void>;
  rereads: QueryKey;
}

export function useHostFeed(feed: HostFeed): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  const latestFeed = useEffectEvent(() => feed);
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, { ...latestFeed(), signal: stop.signal });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient]);
}
