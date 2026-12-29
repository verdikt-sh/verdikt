import { useHostFeed } from "~/hooks/use-host-feed";
import { useLiveScriptActions } from "~/hooks/use-live-scripts";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";

type Store = ReturnType<typeof useLiveScriptActions>;

async function follow(store: Store, signal: AbortSignal): Promise<void> {
  const batches = await orpc.script.watchLive.call(undefined, { signal });
  for await (const { scripts } of batches) {
    store.replace(scripts);
  }
}

export function useLiveScriptsFeed(): void {
  const store = useLiveScriptActions();
  useHostFeed({
    name: "running scripts",
    follow: (signal) => follow(store, signal),
    rereads: taskListQuery().queryKey,
  });
}
