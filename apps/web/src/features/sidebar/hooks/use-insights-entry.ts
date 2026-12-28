import { useServer } from "~/api/server.queries";
import { useStorageStatus } from "~/api/storage-status.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { readsEveryone } from "~/lib/insights-access";

export type InsightsEntry = { runningOut: boolean };

export function useInsightsEntry(): InsightsEntry {
  const { current } = useShownSpace();
  const connections = useServer().data?.connections;
  const storage = useStorageStatus(current);
  const shown = connections?.find(({ orgId }) => orgId === current);
  return {
    runningOut:
      shown !== undefined &&
      readsEveryone(shown) &&
      storage?.runningOut === true,
  };
}
