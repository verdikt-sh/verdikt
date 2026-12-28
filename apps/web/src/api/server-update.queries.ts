import type { OrganisationServerUpdate, ServerUpdateRead } from "@repo/sdk";
import {
  type UseQueryResult,
  useQueries,
  useQuery,
} from "@tanstack/react-query";

import { useKnownConnections } from "~/api/server.queries";
import { serverUpdateQuery } from "~/lib/server-update-query";

export type ReadServerUpdate = {
  update: OrganisationServerUpdate | null;
  rereading: boolean;
  reread: () => void;
};

function useAdministered(): string[] {
  const { connections } = useKnownConnections();
  return (connections ?? [])
    .filter(({ account }) => account.role !== "member")
    .map(({ orgId }) => orgId);
}

function updatesOf(
  results: UseQueryResult<ServerUpdateRead>[],
): OrganisationServerUpdate[] {
  return results.flatMap(({ data }) => data ?? []);
}

export function useServerUpdates(): readonly OrganisationServerUpdate[] {
  return useQueries({
    queries: useAdministered().map(serverUpdateQuery),
    combine: updatesOf,
  });
}

export function useServerUpdate(orgId: string | null): ReadServerUpdate {
  const administers = useAdministered().some((one) => one === orgId);
  const { data, isFetching, refetch } = useQuery({
    ...serverUpdateQuery(orgId ?? ""),
    enabled: administers,
  });
  return {
    update: administers ? (data ?? null) : null,
    rereading: isFetching,
    reread: () => {
      void refetch();
    },
  };
}
