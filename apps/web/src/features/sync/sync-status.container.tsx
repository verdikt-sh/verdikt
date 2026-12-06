import { useEffect } from "react";

import { useWakeSync } from "~/api/sync.mutations";
import { type SyncUploaded, useSyncStatusFeed } from "~/api/sync.queries";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { notify } from "~/lib/notify";
import { formatDocuments, formatTasks } from "~/lib/sync-counts";

export function SyncStatusContainer() {
  const organisation =
    useCurrentConnection().connection?.organisation.name ?? null;
  const { mutate: wake } = useWakeSync();

  useEffect(() => {
    const online = (): void => {
      wake();
    };
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
    };
  }, [wake]);

  useSyncStatusFeed(({ tasks, documents }: SyncUploaded) => {
    if (organisation === null || tasks + documents === 0) {
      return;
    }
    notify("SYNC.UPLOADED", {
      tasks: formatTasks(tasks),
      documents: formatDocuments(documents),
      organisation,
    });
  });

  return null;
}
