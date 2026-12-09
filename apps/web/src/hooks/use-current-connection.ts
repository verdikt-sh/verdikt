import type { Server, ServerConnection } from "@repo/sdk";

import { useServer } from "~/api/server.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";

export function connectionOf(
  server: Server | undefined,
  orgId: string | null | undefined,
): ServerConnection | null {
  return server?.connections.find((kept) => kept.orgId === orgId) ?? null;
}

export function useCurrentConnection(): {
  orgId: string | null;
  connection: ServerConnection | null;
  isPending: boolean;
} {
  const server = useServer();
  const { current, isPending } = useShownSpace();
  return {
    orgId: current,
    connection: connectionOf(server.data, current),
    isPending,
  };
}
