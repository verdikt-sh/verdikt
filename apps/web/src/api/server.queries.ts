import type { ServerConnection, SignedOutOrganisations } from "@repo/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import {
  accessLinkQuery,
  devicesQuery,
  membersQuery,
  serverQuery,
} from "~/lib/host-queries";

type KnownConnections = {
  connections: readonly ServerConnection[] | null;
  pending: boolean;
};

export type SignedOutOrganisation =
  SignedOutOrganisations["organisations"][number];

const NONE: SignedOutOrganisations["organisations"] = [];

export function useServer() {
  return useQuery({ ...serverQuery(), refetchOnMount: false });
}

function useSignedOutQuery() {
  return useQuery(orpc.server.listSignedOut.queryOptions());
}

export function useSignedOutOrganisations(): SignedOutOrganisations["organisations"] {
  return useSignedOutQuery().data?.organisations ?? NONE;
}

export function useSignedOutOrganisation(
  orgId: string | null,
): SignedOutOrganisation | "waiting" | null {
  const { data, isPending } = useSignedOutQuery();
  if (orgId === null) {
    return null;
  }
  return isPending
    ? "waiting"
    : (data?.organisations.find((one) => one.orgId === orgId) ?? null);
}

export function useDevices(orgId: string | null, enabled: boolean) {
  return useQuery({ ...devicesQuery(orgId), enabled });
}

export function useAccessLink() {
  return useQuery(accessLinkQuery());
}

export function useMembers(orgId: string | null, enabled: boolean) {
  return useQuery({ ...membersQuery(orgId), enabled });
}

export function useRefreshMembers() {
  const queryClient = useQueryClient();
  return (): void => {
    void queryClient.invalidateQueries({
      queryKey: orpc.server.listMembers.key(),
    });
  };
}

export function useKnownConnections(): KnownConnections {
  const { data, isFetchedAfterMount } = useServer();
  return {
    connections: data?.connections ?? null,
    pending: data === undefined && !isFetchedAfterMount,
  };
}

export function useAnyConnection(): boolean | null {
  const { connections } = useKnownConnections();
  return connections === null ? null : connections.length > 0;
}
