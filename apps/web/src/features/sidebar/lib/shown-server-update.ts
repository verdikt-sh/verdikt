import type { OrganisationServerUpdate, ServerConnection } from "@repo/sdk";

import type { DismissedServerUpdates } from "~/features/sidebar/lib/dismissed-server-updates";

type ShownServerUpdateInput = {
  updates: readonly OrganisationServerUpdate[];
  connections: readonly ServerConnection[];
  current: string | null;
  dismissed: DismissedServerUpdates;
};

export function shownServerUpdate({
  updates,
  connections,
  current,
  dismissed,
}: ShownServerUpdateInput): OrganisationServerUpdate | null {
  const paused = new Set(
    connections
      .filter(({ incompatibility }) => incompatibility !== null)
      .map(({ orgId }) => orgId),
  );
  const currentFirst = updates.toSorted(
    (one, other) =>
      Number(other.orgId === current) - Number(one.orgId === current),
  );
  return (
    currentFirst.find(({ progress }) => progress !== null) ??
    currentFirst.find(
      ({ orgId, version, way, offered }) =>
        version !== null &&
        way !== "unknown" &&
        offered !== null &&
        !paused.has(orgId) &&
        dismissed[orgId] !== offered.version,
    ) ??
    null
  );
}
