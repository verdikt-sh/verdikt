import type { Server, TaskList } from "@repo/sdk";
import type { PlaceAppLink } from "@repo/sdk/electron-bridge";
import type { NotificationTarget } from "@repo/sdk/notification";
import type { FlowConversation, ToolConversation } from "@repo/sdk/task";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";

import { useCommentViewActions } from "~/hooks/use-comment-view";
import { connectionOf } from "~/hooks/use-current-connection";
import { useCurrentOrganisation } from "~/hooks/use-current-organisation";
import { automationListQuery } from "~/lib/automation-queries";
import { documentArrival } from "~/lib/doc-link";
import { serverQuery, taskListQuery } from "~/lib/host-queries";
import type { Space } from "~/lib/in-space";
import { stepLink } from "~/lib/step-link";
import { toolSearchIn } from "~/lib/tool-ref";

type TaskNotificationTarget = Exclude<
  NotificationTarget,
  {
    kind:
      | "storage"
      | "automation"
      | "held-run"
      | "agents"
      | "unsent"
      | "organisation";
  }
>;

const ORGANISATION_PAGES = {
  storage: { to: "/insights", search: { tab: "storage" } },
  unsent: { to: "/settings/organization/not-sent" },
  organisation: { to: "/settings/organization" },
} as const;

export function spaceOfTarget(
  queryClient: QueryClient,
  target: TaskNotificationTarget | PlaceAppLink,
): Space | undefined {
  const server = queryClient.getQueryData<Server>(serverQuery().queryKey);
  const tasks = queryClient.getQueryData<TaskList>(taskListQuery().queryKey);
  const mine = tasks?.tasks.find((task) => task.id === target.taskId);
  const orgId =
    target.kind === "thread" || target.kind === "place"
      ? target.memberTask
        ? (target.orgId ?? undefined)
        : (mine?.orgId ?? target.orgId ?? undefined)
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
    if (target.kind === "agents") {
      await router.navigate({ to: "/settings/agents" });
      return;
    }
    if (
      target.kind === "storage" ||
      target.kind === "unsent" ||
      target.kind === "organisation"
    ) {
      const server = await queryClient.query({
        ...serverQuery(),
        staleTime: Infinity,
      });
      if (connectionOf(server, target.orgId) === null) {
        return;
      }
      showSpace(target.orgId);
      await router.navigate(ORGANISATION_PAGES[target.kind]);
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
    if (target.kind === "task") {
      await router.navigate({
        to: "/tasks/$taskId",
        params: { taskId: target.taskId },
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
    await router.navigate(documentArrival(target));
  };
}
