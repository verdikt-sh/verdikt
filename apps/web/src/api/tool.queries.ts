import type { ToolDetail, ToolGroups } from "@repo/sdk";
import {
  type QueryClient,
  skipToken,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import { rereadEvenIfPreloading } from "~/lib/reread";
import { toolGroupsQuery, toolQuery } from "~/lib/tool-queries";
import type { ToolRef } from "~/lib/tool-ref";

export function useToolGroups(): {
  groups: ToolGroups | null;
  failed: boolean;
} {
  const query = useQuery(toolGroupsQuery());
  return { groups: query.data ?? null, failed: query.isError };
}

export function useToolDetail(ref: ToolRef | null): ToolDetail | null {
  return (
    useQuery(
      ref === null
        ? {
            queryKey: orpc.tool.get.queryKey({ input: skipToken }),
            queryFn: skipToken,
          }
        : toolQuery(ref),
    ).data ?? null
  );
}

async function followCatalog(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const changes = await orpc.tool.watchCatalog.call(undefined, { signal });
  for (;;) {
    const change = await changes.next();
    if (change.done === true) {
      return;
    }
    void rereadEvenIfPreloading(queryClient, orpc.tool.key());
  }
}

export function useToolCatalogFeed(): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "tool catalog",
      signal: stop.signal,
      follow: (signal) => followCatalog(queryClient, signal),
      rereads: orpc.tool.key(),
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient]);
}
