import { useHostFeed } from "~/hooks/use-host-feed";
import { useTaskRunningActions } from "~/hooks/use-task-running";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";

type Store = ReturnType<typeof useTaskRunningActions>;

async function follow(store: Store, signal: AbortSignal): Promise<void> {
  const batches = await orpc.task.watchRunning.call(undefined, { signal });
  for await (const { changes } of batches) {
    store.apply(changes);
  }
}

export function useTaskRunningFeed(): void {
  const store = useTaskRunningActions();
  useHostFeed({
    name: "task readings",
    follow: (signal) => follow(store, signal),
    rereads: taskListQuery().queryKey,
  });
}
