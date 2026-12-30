import { type QueryClient, useQueryClient } from "@tanstack/react-query";

import { useHostFeed } from "~/hooks/use-host-feed";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";

async function follow(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const titles = await orpc.session.watchTitles.call(undefined, { signal });
  while ((await titles.next()).done !== true) {
    void queryClient.invalidateQueries({
      queryKey: taskListQuery().queryKey,
    });
  }
}

export function useSessionTitleFeed(): void {
  const queryClient = useQueryClient();
  useHostFeed({
    name: "session titles",
    follow: (signal) => follow(queryClient, signal),
    rereads: taskListQuery().queryKey,
  });
}
