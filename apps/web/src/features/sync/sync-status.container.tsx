import { useEffect } from "react";

import { useServer } from "~/api/server.queries";
import { useWakeSync } from "~/api/sync.mutations";
import {
  type SyncUploaded,
  useRefusalNotices,
  useSyncStatusFeed,
} from "~/api/sync.queries";
import {
  connectionOf,
  useCurrentConnection,
} from "~/hooks/use-current-connection";
import { notify, notifyReportable } from "~/lib/notify";
import { formatChanges, formatDocuments, formatTasks } from "~/lib/sync-counts";

export function SyncStatusContainer() {
  const organisation =
    useCurrentConnection().connection?.organisation.name ?? null;
  const server = useServer().data;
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

  useSyncStatusFeed({
    onUploaded: ({ tasks, documents }: SyncUploaded) => {
      if (organisation === null || tasks + documents === 0) {
        return;
      }
      notify("SYNC.UPLOADED", {
        tasks: formatTasks(tasks),
        documents: formatDocuments(documents),
        organisation,
      });
    },
    onRestored: ({ orgId }) => {
      const restored = connectionOf(server, orgId);
      if (restored !== null) {
        notify("SYNC.RESTORED", { organisation: restored.organisation.name });
      }
    },
  });

  useRefusalNotices(({ title, refusals }, refusedBy) => {
    const values = {
      organisation: refusedBy.organisation.name,
      server: refusedBy.server.host,
    };
    if (title === null) {
      notifyReportable("SYNC.REFUSED_MANY", {
        ...values,
        changes: formatChanges(refusals),
      });
      return;
    }
    notifyReportable("SYNC.REFUSED_ONE", { ...values, title });
  });

  return null;
}
