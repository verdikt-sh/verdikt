import type { Server, TaskList } from "@repo/sdk";
import type { NotificationTarget } from "@repo/sdk/notification";
import type { FlowConversation, ToolConversation } from "@repo/sdk/task";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";

import { useCommentViewActions } from "~/hooks/use-comment-view";
import { connectionOf } from "~/hooks/use-current-connection";
import { useCurrentOrganisation } from "~/hooks/use-current-organisation";
import { automationListQuery } from "~/lib/automation-queries";
import { serverQuery, taskListQuery } from "~/lib/host-queries";
import type { Space } from "~/lib/in-space";
import { cleared, PANEL_KEYS, type PanelSearch } from "~/lib/panel-search";
import { stepLink } from "~/lib/step-link";
import { awaitArrival, linkedPanel } from "~/lib/task-panels";
import { toolSearchIn } from "~/lib/tool-ref";

type TaskNotificationTarget = Exclude<
  NotificationTarget,
  { kind: "storage" | "automation" | "held-run" }
>;

function spaceOfTarget(
  queryClient: QueryClient,
  target: TaskNotificationTarget,
): Space | undefined {
  const server = queryClient.getQueryData<Server>(serverQuery().queryKey);
  const tasks = queryClient.getQueryData<TaskList>(taskListQuery().queryKey);
  const mine = tasks?.tasks.find((task) => task.id === target.taskId);
  const orgId =
    target.kind === "thread"
      ? target.memberTask
        ? target.orgId
        : (mine?.orgId ?? target.orgId)
      : mine?.orgId;
  if (orgId === undefined || server === undefined) {
    return undefined;
  }
  return server.connections.some((kept) => kept.orgId === orgId) ? orgId : null;
}

async function spaceOfAutomation(
  queryClient: QueryClient,
  automationId: string,
): Promise<Space | undefined> {
  const server = await queryClient.query({
    ...serverQuery(),
    staleTime: Infinity,
  });
  const spaces = [null, ...server.connections.map(({ orgId }) => orgId)];
  const found = await Promise.all(
    spaces.map(async (space) => {
      const { automations } = await queryClient.query(
        automationListQuery(space),
      );
      return automations.some(({ id }) => id === automationId);
    }),
  );
  const at = found.indexOf(true);
  return at === -1 ? undefined : spaces[at];
}

function conversationOf(
  queryClient: QueryClient,
  taskId: string,
): FlowConversation | ToolConversation | undefined {
  const list = queryClient.getQueryData<TaskList>(taskListQuery().queryKey);
  return (
    list?.flowConversations.find(({ task }) => task.id === taskId) ??
    list?.toolConversations.find(({ task }) => task.id === taskId)
  );
}

export function useOpenNotificationTarget(): (
  target: NotificationTarget,
) => Promise<void> {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { request } = useCommentViewActions();
  const { showSpace } = useCurrentOrganisation();
  return async (target) => {
    if (target.kind === "storage") {
      const server = await queryClient.query({
        ...serverQuery(),
        staleTime: Infinity,
      });
      if (connectionOf(server, target.orgId) === null) {
        return;
      }
      showSpace(target.orgId);
      await router.navigate({ to: "/insights", search: { tab: "storage" } });
      return;
    }
    if (target.kind === "automation" || target.kind === "held-run") {
      const { automationId } = target;
      const home = await spaceOfAutomation(queryClient, automationId).catch(
        () => undefined,
      );
      if (home !== undefined) {
        showSpace(home);
      }
      await router.navigate(
        target.kind === "automation"
          ? { to: "/automations/$automationId", params: { automationId } }
          : {
              to: "/automations/$automationId/runs/$occurrenceId",
              params: { automationId, occurrenceId: target.occurrenceId },
            },
      );
      return;
    }
    const space = spaceOfTarget(queryClient, target);
    if (space !== undefined) {
      showSpace(space);
    }
    if (target.kind === "session") {
      const conversation = conversationOf(queryClient, target.taskId);
      if (conversation !== undefined) {
        await router.navigate(
          "flowId" in conversation
            ? {
                to: "/flows/$flowId/edit",
                params: { flowId: conversation.flowId },
                search: { conversation: target.taskId },
              }
            : {
                to: "/flows/tools/edit/$",
                params: { _splat: conversation.toolName },
                search: {
                  ...toolSearchIn(conversation.repoId),
                  conversation: target.taskId,
                },
              },
        );
        return;
      }
      await router.navigate({
        to: "/tasks/$taskId/sessions/$sessionId",
        params: { taskId: target.taskId, sessionId: target.sessionId },
      });
      return;
    }
    if (target.kind === "step") {
      await router.navigate(
        stepLink(target.taskId, {
          kind: "step",
          runId: target.runId,
          seq: target.seq,
        }),
      );
      return;
    }
    request({
      taskId: target.taskId,
      path: target.path,
      threadId: target.threadId,
      commentId: null,
    });
    awaitArrival({ taskId: target.taskId, path: target.path });
    await router.navigate({
      to: target.memberTask ? "/board/tasks/$taskId" : "/tasks/$taskId",
      params: { taskId: target.taskId },
      search: <Search extends PanelSearch>(previous: Search) => ({
        ...previous,
        ...cleared(PANEL_KEYS),
        ...linkedPanel(target.taskId, target.path),
      }),
    });
  };
}
