import type { ServerConnection, SyncStatus, SyncUnsent } from "@repo/sdk";

import { useAgentAccounts } from "~/api/agent-account.queries";
import { useUnreadCommentsByTask } from "~/api/comment.queries";
import { useExportRunning } from "~/api/export.mutations";
import { useServer } from "~/api/server.queries";
import { useLeaving } from "~/api/sync.mutations";
import { useLiveUpdates, useSyncStatus } from "~/api/sync.queries";
import { useTaskList } from "~/api/task.queries";
import { useSyncUnsent, useUnsentItems } from "~/api/unsent.queries";
import {
  SidebarFooter,
  type SidebarFooterStatus,
} from "~/features/sidebar/components/sidebar-footer";
import { useCurrentOrganisation } from "~/hooks/use-current-organisation";
import { useTasksWaitingOnYou } from "~/hooks/use-session-statuses";
import { useShownSyncing } from "~/hooks/use-shown-syncing";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";
import { accountTextOf, hasSeveralAccounts } from "~/lib/agent-accounts";
import type { Space } from "~/lib/in-space";
import { askProblemReport } from "~/lib/problem-report-ask";
import { waitingHere } from "~/lib/sync-counts";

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

function withTrouble(
  status: SidebarFooterStatus | null,
  { unsent: { count }, live }: { unsent: SyncUnsent; live: boolean },
): SidebarFooterStatus | null {
  if (status?.state !== "synced" && status?.state !== "syncing") {
    return status;
  }
  if (count > 0) {
    return { state: "not-sent", count, syncing: status.state === "syncing" };
  }
  return live ? status : { state: "live-off" };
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
  const exporting = useExportRunning();
  return (
    <SidebarFooter mode="solo" onReport={reportFrom} exporting={exporting} />
  );
}

function ConnectedFooter({ space, connections }: ConnectedFooterProps) {
  const { overview } = useAgentAccounts();
  const accountIn = (of: Space): string | null =>
    hasSeveralAccounts(overview) ? accountTextOf(overview, of) : null;
  const unread = useUnreadSpaces();
  const leaving = useLeaving();
  const status = useSyncStatus(footerStatus).data ?? null;
  const waiting = useSyncStatus(waitingHere).data ?? 0;
  const offline = useShownUnreachable(
    status?.state === "offline" ? "unreachable" : "reachable",
  );
  const graced = status?.state === "offline" && !offline ? SYNCING : status;
  const syncing = useShownSyncing(graced?.state === "syncing");
  const shownStatus = graced?.state === "synced" && syncing ? SYNCING : graced;
  const unsent = useSyncUnsent();
  const live = useLiveUpdates();
  const { items, failed } = useUnsentItems();
  const shown = connections.find(({ orgId }) => orgId === space.current);
  return (
    <SidebarFooter
      mode="connected"
      onReport={reportFrom}
      organisations={connections.map(({ orgId, organisation }) => ({
        orgId,
        name: organisation.name,
        account: accountIn(orgId),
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
              status: withTrouble(shownStatus, { unsent, live }),
            }
      }
      notSent={
        waiting > unsent.count
          ? { count: waiting, asOne: true, items: null, failed: false }
          : { count: unsent.count, asOne: unsent.trouble, items, failed }
      }
      personalAccount={accountIn(null)}
      personalUnread={space.current !== null && unread.has(null)}
      onSwitch={(next) => {
        void space.switchTo(next);
      }}
    />
  );
}
