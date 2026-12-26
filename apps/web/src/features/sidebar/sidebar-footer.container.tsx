import type { ServerConnection, SyncStatus } from "@repo/sdk";

import { useUnreadCommentsByTask } from "~/api/comment.queries";
import { useServer } from "~/api/server.queries";
import { useStorageStatus } from "~/api/storage-status.queries";
import { useLeaving } from "~/api/sync.mutations";
import { useSyncStatus } from "~/api/sync.queries";
import { useTaskList } from "~/api/task.queries";
import { ExportButton } from "~/components/export-button";
import {
  SidebarFooter,
  type SidebarFooterStatus,
} from "~/features/sidebar/components/sidebar-footer";
import { useCurrentOrganisation } from "~/hooks/use-current-organisation";
import { useExport } from "~/hooks/use-export";
import { useTasksWaitingOnYou } from "~/hooks/use-session-statuses";
import { useShownSyncing } from "~/hooks/use-shown-syncing";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";
import { readsInsights } from "~/lib/insights-access";
import { askProblemReport } from "~/lib/problem-report-ask";

type ConnectedFooterProps = {
  space: ReturnType<typeof useCurrentOrganisation>;
  connections: readonly ServerConnection[];
};

const SYNCING: SidebarFooterStatus = { state: "syncing" };

function reportFrom(anchor: DOMRect): void {
  askProblemReport("report", { failure: null, anchor });
}

function footerStatus(status: SyncStatus): SidebarFooterStatus | null {
  if (status.state === "uploading") {
    return { state: "uploading", percent: status.percent };
  }
  if (status.state === "solo") {
    return null;
  }
  return { state: status.state };
}

function useUnreadSpaces(): ReadonlySet<string | null> {
  const unreadByTask = useUnreadCommentsByTask();
  const tasks = useTaskList().data?.tasks ?? [];
  const waiting = new Set(useTasksWaitingOnYou(tasks));
  return new Set(
    tasks.flatMap(({ id, orgId }) =>
      waiting.has(id) || (unreadByTask.get(id) ?? 0) > 0 ? [orgId] : [],
    ),
  );
}

export function SidebarFooterContainer() {
  const space = useCurrentOrganisation();
  const connections = useServer().data?.connections;
  if (space.isPending || connections === undefined) {
    return null;
  }
  return connections.length === 0 ? (
    <SoloFooter />
  ) : (
    <ConnectedFooter space={space} connections={connections} />
  );
}

function SoloFooter() {
  const work = useExport();
  return (
    <SidebarFooter
      mode="solo"
      onReport={reportFrom}
      action={
        <ExportButton
          placement="footer"
          pending={work.pending}
          onExport={work.run}
        />
      }
    />
  );
}

function ConnectedFooter({ space, connections }: ConnectedFooterProps) {
  const storage = useStorageStatus(space.current);
  const unread = useUnreadSpaces();
  const leaving = useLeaving();
  const status = useSyncStatus(footerStatus).data ?? null;
  const offline = useShownUnreachable(
    status?.state === "offline" ? "unreachable" : "reachable",
  );
  const graced = status?.state === "offline" && !offline ? SYNCING : status;
  const syncing = useShownSyncing(graced?.state === "syncing");
  const shownStatus = graced?.state === "synced" && syncing ? SYNCING : graced;
  const shown = connections.find(({ orgId }) => orgId === space.current);
  return (
    <SidebarFooter
      mode="connected"
      onReport={reportFrom}
      organisations={connections.map(({ orgId, organisation }) => ({
        orgId,
        name: organisation.name,
        unread: orgId !== space.current && unread.has(orgId),
        leaving: leaving.has(orgId),
      }))}
      shown={
        shown === undefined
          ? null
          : {
              orgId: shown.orgId,
              name: shown.organisation.name,
              server: shown.server.host,
              readsInsights: readsInsights(shown),
              storageAlert: storage?.runningOut === true,
              status: shownStatus,
            }
      }
      personalUnread={space.current !== null && unread.has(null)}
      onSwitch={(next) => {
        void space.switchTo(next);
      }}
    />
  );
}
