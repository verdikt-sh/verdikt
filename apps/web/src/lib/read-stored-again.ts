import type { QueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

export function readStoredAgain(
  queryClient: QueryClient,
  orgId: string,
): Promise<unknown> {
  const input = { input: { orgId } };
  return Promise.all(
    [
      orpc.insights.storage,
      orpc.insights.storagePolicies,
      orpc.insights.storageBreakdown,
      orpc.insights.overview,
    ].map((read) =>
      queryClient.invalidateQueries({ queryKey: read.key(input) }),
    ),
  );
}
