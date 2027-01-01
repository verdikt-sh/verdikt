import type {
  InsightsStorage,
  InsightsStorageInput,
  InsightsStoragePolicies,
} from "@repo/sdk";
import {
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";

export function useStoragePolicies(
  orgId: string,
): UseQueryResult<InsightsStoragePolicies> {
  return useQuery(
    orpc.insights.storagePolicies.queryOptions({ input: { orgId } }),
  );
}

export function useReadStorageAgain(
  input: InsightsStorageInput,
): () => Promise<InsightsStorage> {
  const queryClient = useQueryClient();
  return () =>
    queryClient.query(
      orpc.insights.storage.queryOptions({ input, staleTime: 0 }),
    );
}

export function useStorageAsRead(
  input: InsightsStorageInput,
): () => InsightsStorage | null {
  const queryClient = useQueryClient();
  return () =>
    queryClient.getQueryData(
      orpc.insights.storage.queryOptions({ input }).queryKey,
    ) ?? null;
}
