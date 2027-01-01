import type { ShortcutChanges } from "@repo/sdk/electron-bridge";
import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  Outlet,
  useMatches,
} from "@tanstack/react-router";

import { useAgentAccountsFeed } from "~/api/agent-account.queries";
import { useAutomationFeed, useShownTaskFeed } from "~/api/automation.queries";
import { useCommandQuestionFeed } from "~/api/command-question.queries";
import { useCostFeed } from "~/api/cost.queries";
import { useDeviceStorageFeed } from "~/api/device-storage-feed.queries";
import { useFlowCatalogFeed, useFlowRunFeed } from "~/api/flow.queries";
import { useLiveScriptsFeed } from "~/api/live-scripts.queries";
import { usePreferences } from "~/api/preference.queries";
import { useTaskRunningFeed } from "~/api/task-running.queries";
import { useToolFeeds } from "~/api/tool.queries";
import { BannerSlotProvider } from "~/components/app-shell/banner-slot";
import { KeymapProvider } from "~/components/app-shell/keymap-provider";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { CommandMenuContainer } from "~/features/command-menu/command-menu.container";
import { HostConnectionContainer } from "~/features/host/host-connection.container";
import { LabelDialogContainer } from "~/features/labels/label-dialog.container";
import { NotificationBannersContainer } from "~/features/notifications/notification-banners.container";
import { ProblemReportContainer } from "~/features/problem-report/problem-report.container";
import { ServerCompatibilityContainer } from "~/features/server/server-compatibility.container";
import { QuitConfirmContainer } from "~/features/session-status/quit-confirm.container";
import { SessionStatusContainer } from "~/features/session-status/session-status.container";
import { OpenFileContainer } from "~/features/shortcuts/open-file.container";
import { ShortcutsContainer } from "~/features/shortcuts/shortcuts.container";
import { SignedOutBannerContainer } from "~/features/signed-out/signed-out-banner.container";
import { StorageBannerContainer } from "~/features/storage-alert/storage-banner.container";
import { StorageStatusContainer } from "~/features/storage-alert/storage-status.container";
import { SyncStatusContainer } from "~/features/sync/sync-status.container";
import { TerminalAttachContainer } from "~/features/terminal/terminal-attach.container";
import { useAgentDetection } from "~/hooks/use-agent-detection";
import { useAppLink } from "~/hooks/use-app-link";
import { useResumeSignIns } from "~/hooks/use-sign-in-account";
import { useOwnTaskId } from "~/hooks/use-task-on-screen";
import { useUpdateCheckMenu } from "~/hooks/use-update-check-menu";
import { agentAccountsQuery } from "~/lib/agent-accounts-query";
import { agentQuery, agentsQuery } from "~/lib/agent-queries";
import { serverQuery, syncStatusQuery } from "~/lib/host-queries";
import { reportWriterQuery } from "~/lib/report-writer-query";

export type RouterContext = { queryClient: QueryClient };

const NO_CHANGES: ShortcutChanges = {};

const OPEN_APP_ROUTES: ReadonlySet<string> = new Set(["/_app", "/settings"]);

function UserKeymap({ children }: { children: React.ReactNode }) {
  const changes = usePreferences().data?.shortcuts ?? NO_CHANGES;
  return <KeymapProvider changes={changes}>{children}</KeymapProvider>;
}

function OpenAppFeeds() {
  useTaskRunningFeed();
  useLiveScriptsFeed();
  useCommandQuestionFeed();
  useFlowRunFeed();
  useFlowCatalogFeed();
  useToolFeeds();
  useAgentAccountsFeed(useResumeSignIns());
  useAutomationFeed();
  useShownTaskFeed(useOwnTaskId());
  useCostFeed();
  useDeviceStorageFeed();

  return (
    <>
      <SessionStatusContainer />
      <QuitConfirmContainer />
    </>
  );
}

function RootLayout() {
  useAppLink();
  useUpdateCheckMenu();
  useAgentDetection();
  const open = useMatches({
    select: (matches) =>
      matches.some((match) => OPEN_APP_ROUTES.has(match.routeId)),
  });

  return (
    <UserKeymap>
      <TooltipProvider>
        <BannerSlotProvider>
          <HostConnectionContainer />
          <ToasterMount />
          <ShortcutsContainer />
          <OpenFileContainer />
          <CommandMenuContainer />
          <LabelDialogContainer appOpen={open} />
          <ProblemReportContainer />
          <ServerCompatibilityContainer />
          <SyncStatusContainer />
          <StorageStatusContainer />
          <NotificationBannersContainer />
          <TerminalAttachContainer />
          {open && <OpenAppFeeds />}
          {open && <StorageBannerContainer />}
          {open && <SignedOutBannerContainer />}
          <Outlet />
        </BannerSlotProvider>
      </TooltipProvider>
    </UserKeymap>
  );
}

export const Route = createRootRouteWithContext<RouterContext>()({
  loader: ({ context }) => {
    void context.queryClient.query(syncStatusQuery()).catch(() => null);
    void context.queryClient.query(serverQuery()).catch(() => null);
    void context.queryClient
      .query(agentsQuery())
      .then(({ agents }) =>
        Promise.all(
          agents.map(({ id }) =>
            context.queryClient.query(agentQuery(id)).catch(() => null),
          ),
        ),
      )
      .catch(() => null);
    void context.queryClient.query(agentAccountsQuery()).catch(() => null);
    void context.queryClient.query(reportWriterQuery()).catch(() => null);
  },
  component: RootLayout,
});
