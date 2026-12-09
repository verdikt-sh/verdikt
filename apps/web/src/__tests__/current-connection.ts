import type { ServerConnection } from "@repo/sdk";
import type { QueryClient } from "@tanstack/react-query";

import { preferencesShowing } from "~/__tests__/server-state";
import { preferencesQuery, serverQuery } from "~/lib/host-queries";

export function seedCurrentConnection(
  queryClient: QueryClient,
  connection: ServerConnection | null,
): void {
  queryClient.setQueryData(serverQuery().queryKey, {
    connections: connection === null ? [] : [connection],
    shown: connection?.orgId ?? null,
  });
  queryClient.setQueryData(preferencesQuery().queryKey, (kept) => ({
    ...(kept ?? preferencesShowing(null)),
    currentOrganisation: connection?.orgId ?? null,
  }));
}
