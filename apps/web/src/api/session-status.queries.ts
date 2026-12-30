import { useHostFeed } from "~/hooks/use-host-feed";
import { useSessionStatusActions } from "~/hooks/use-session-statuses";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";

type Store = ReturnType<typeof useSessionStatusActions>;

async function follow(store: Store, signal: AbortSignal): Promise<void> {
  const batches = await orpc.session.watchStatuses.call(undefined, {
    signal,
  });
  let first = true;
  for await (const { changes } of batches) {
    if (first) {
      first = false;
      store.replace(changes);
    } else {
      store.apply(changes);
    }
  }
}

export function useSessionStatusFeed(): void {
  const store = useSessionStatusActions();
  useHostFeed({
    name: "session statuses",
    follow: (signal) => follow(store, signal),
    rereads: taskListQuery().queryKey,
  });
}
