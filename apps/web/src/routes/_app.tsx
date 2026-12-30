import {
  createFileRoute,
  Outlet,
  redirect,
  useMatches,
  useParams,
} from "@tanstack/react-router";

import { useTaskOfOtherSpace } from "~/components/app-shell/other-space-page";
import { ArchiveConfirmContainer } from "~/features/archive/archive-confirm.container";
import { DocumentCommentsContainer } from "~/features/comments/document-comments.container";
import { MoveConfirmContainer } from "~/features/move-task/move-confirm.container";
import { NewTaskInsteadContainer } from "~/features/new-task/new-task-instead.container";
import { ReaderPanelContainer } from "~/features/reader/reader-panel.container";
import { ReopenTabContainer } from "~/features/reader/reopen-tab.container";
import { ToolScriptContainer } from "~/features/reader/tool-script.container";
import { ServerBannerContainer } from "~/features/server/server-banner.container";
import { ShellContainer } from "~/features/shell/shell.container";
import { SidebarFooterContainer } from "~/features/sidebar/sidebar-footer.container";
import { SidebarContainer } from "~/features/sidebar/sidebar.container";
import { TerminalPreloadContainer } from "~/features/terminal/terminal-preload.container";
import { ToolQuestionContainer } from "~/features/tools/tool-question.container";
import { ToolsUsedContainer } from "~/features/tools/tools-used.container";
import { useRememberAppScreen } from "~/hooks/use-remember-app-screen";
import { useRememberLastPlace } from "~/hooks/use-remember-last-place";
import { agentModelsQuery, loadDefaultAgent } from "~/lib/agent-queries";
import { playedAgents } from "~/lib/agents";
import { automationListQuery } from "~/lib/automation-queries";
import { chosenRepoOf } from "~/lib/chosen-repo";
import { guardFirstLaunch } from "~/lib/first-launch";
import {
  branchListQuery,
  flowGroupsQuery,
  flowListQuery,
  launchScriptQuery,
  preferencesQuery,
  repoListQuery,
  serverQuery,
  skillListQuery,
  taskListQuery,
  taskPanelsQuery,
} from "~/lib/host-queries";
import { keepTabsInTheirTask } from "~/lib/panel-owner";
import {
  panelSearchMiddlewares,
  validatePanelSearch,
} from "~/lib/panel-search";
import { startAskOf, startRefOf } from "~/lib/start-ask";
import { hostPanelsMerged, mergeTaskPanels } from "~/lib/task-panels";
import { toolGroupsQuery } from "~/lib/tool-queries";

function paramOf(params: object, name: string): string | null {
  const value: unknown = Reflect.get(params, name);
  return typeof value === "string" ? value : null;
}

function AppLayout() {
  const screen = useMatches({
    select: (matches) => matches.at(-1)?.staticData,
  });
  const script = screen?.toolScript === true;
  const elsewhere = useTaskOfOtherSpace(
    useParams({ strict: false, select: (params) => params.taskId ?? null }),
  );
  useRememberLastPlace();
  useRememberAppScreen();

  return (
    <>
      <ServerBannerContainer />
      <ArchiveConfirmContainer />
      <MoveConfirmContainer />
      <NewTaskInsteadContainer />
      <ToolQuestionContainer />
      <TerminalPreloadContainer />
      <ShellContainer
        sidebar={<SidebarContainer footer={<SidebarFooterContainer />} />}
        title={screen?.title}
        rightPanel={
          script ? (
            <ToolScriptContainer />
          ) : (
            <ReaderPanelContainer
              comments={<DocumentCommentsContainer />}
              tools={<ToolsUsedContainer />}
            />
          )
        }
        script={script}
        elsewhere={elsewhere}
        list={screen?.rightPanel !== false}
      >
        <ReopenTabContainer />
        <Outlet />
      </ShellContainer>
    </>
  );
}

export const Route = createFileRoute("/_app")({
  validateSearch: validatePanelSearch,
  search: { middlewares: panelSearchMiddlewares },
  beforeLoad: async ({
    context,
    params,
    search,
    cause,
    preload,
    matches,
    location,
  }) => {
    await guardFirstLaunch({ context });
    if (!hostPanelsMerged()) {
      void context.queryClient
        .query(taskPanelsQuery())
        .then((list) => {
          mergeTaskPanels(list.panels);
        })
        .catch(() => null);
    }
    const next = keepTabsInTheirTask({
      taskId: paramOf(params, "taskId"),
      sessionId: paramOf(params, "sessionId"),
      screen: matches.at(-1)?.fullPath,
      search,
      cause,
      preload,
      entry: location.state.key,
    });
    if (next !== null) {
      throw redirect({ to: ".", search: next, replace: true });
    }
  },
  loader: ({ context }) => {
    void context.queryClient
      .query({ ...taskListQuery(), staleTime: Infinity })
      .catch(() => null);
    void context.queryClient
      .query({ ...serverQuery(), staleTime: Infinity })
      .then(({ shown }) =>
        context.queryClient.query(automationListQuery(shown)),
      )
      .catch(() => null);
    const defaultAgent = loadDefaultAgent(context.queryClient);
    void defaultAgent
      .then((agent) => context.queryClient.query(agentModelsQuery(agent)))
      .catch(() => null);
    void context.queryClient.query(flowGroupsQuery()).catch(() => null);
    void context.queryClient.query(toolGroupsQuery()).catch(() => null);
    void Promise.all([
      context.queryClient.query(repoListQuery()),
      context.queryClient.query(preferencesQuery()),
      defaultAgent,
    ])
      .then(([list, preferences, byDefault]) => {
        if (preferences.agent !== null) {
          void context.queryClient
            .query(agentModelsQuery(preferences.agent))
            .catch(() => null);
        }
        const repo = chosenRepoOf(list.repos, preferences.lastRepo);
        return repo === null
          ? null
          : Promise.all([
              context.queryClient.query(branchListQuery(repo.id)),
              ...playedAgents([null, preferences.agent], byDefault).map(
                (agent) =>
                  context.queryClient.query(
                    skillListQuery(repo.id, { ...startAskOf(repo), agent }),
                  ),
              ),
              context.queryClient.query(
                flowListQuery(repo.id, startAskOf(repo)),
              ),
              context.queryClient.query(
                launchScriptQuery({
                  repoId: repo.id,
                  startRef: startRefOf(repo),
                }),
              ),
            ]);
      })
      .catch(() => null);
  },
  component: AppLayout,
});
