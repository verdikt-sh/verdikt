import type { OrganisationServerUpdate } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { useKnownConnections } from "~/api/server.queries";
import { serverUpdatesQuery } from "~/lib/server-updates-query";

const NONE: readonly OrganisationServerUpdate[] = [];

export function useServerUpdates(): readonly OrganisationServerUpdate[] {
  const { connections } = useKnownConnections();
  const administers =
    connections?.some(({ account }) => account.role !== "member") ?? false;
  const { data } = useQuery({ ...serverUpdatesQuery(), enabled: administers });
  return administers ? (data?.updates ?? NONE) : NONE;
}
