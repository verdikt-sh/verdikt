import { useServer } from "~/api/server.queries";
import { useStorageStatus } from "~/api/storage-status.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { readsInsights } from "~/lib/insights-access";

export type InsightsEntry = { runningOut: boolean };

export function useInsightsEntry(): InsightsEntry | null {
  const { current } = useShownSpace();
  const connections = useServer().data?.connections;
  const storage = useStorageStatus(current);
  const shown = connections?.find(({ orgId }) => orgId === current);
  if (shown === undefined || !readsInsights(shown)) {
    return null;
  }
  return { runningOut: storage?.runningOut === true };
}
