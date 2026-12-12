import type { InsightsStorageStatus, InsightsStorageStatuses } from "@repo/sdk";
import {
  type QueryClient,
  queryOptions,
  skipToken,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";

function statusesKey() {
  return orpc.insights.watchStorageStatus.key();
}

function statusesQuery() {
  return queryOptions<InsightsStorageStatuses>({
    queryKey: statusesKey(),
    queryFn: skipToken,
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

function readAgainWhereItMoved(
  queryClient: QueryClient,
  { organisations }: InsightsStorageStatuses,
): void {
  const known = new Map(
    queryClient
      .getQueryData<InsightsStorageStatuses>(statusesKey())
      ?.organisations.map(({ orgId, storageNumber }) => [orgId, storageNumber]),
  );
  for (const { orgId, storageNumber } of organisations) {
    if (known.has(orgId) && known.get(orgId) !== storageNumber) {
      const input = { input: { orgId } };
      void queryClient.invalidateQueries({
        queryKey: orpc.insights.storage.key(input),
      });
      void queryClient.invalidateQueries({
        queryKey: orpc.insights.overview.key(input),
      });
    }
  }
}

async function follow(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const changes = await orpc.insights.watchStorageStatus.call(
    { after: 0 },
    { signal },
  );
  for await (const change of changes) {
    readAgainWhereItMoved(queryClient, change);
    queryClient.setQueryData<InsightsStorageStatuses>(statusesKey(), change);
  }
}

export function useStorageStatusFeed(): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "storage status",
      signal: stop.signal,
      follow: (signal) => follow(queryClient, signal),
      rereads: statusesKey(),
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient]);
}

export function useStorageStatus(
  orgId: string | null,
): InsightsStorageStatus | undefined {
  return useQuery({
    ...statusesQuery(),
    select: ({ organisations }) =>
      organisations.find((status) => status.orgId === orgId),
  }).data;
}
