import type { NotificationTarget } from "@repo/sdk/notification";
import { useRouter } from "@tanstack/react-router";

import { useCommentViewActions } from "~/hooks/use-comment-view";
import { cleared, PANEL_KEYS, type PanelSearch } from "~/lib/panel-search";
import { awaitArrival, linkedPanel } from "~/lib/task-panels";

export function useOpenNotificationTarget(): (
  target: NotificationTarget,
) => Promise<void> {
  const router = useRouter();
  const { request } = useCommentViewActions();
  return async (target) => {
    if (target.kind === "session") {
      await router.navigate({
        to: "/tasks/$taskId/sessions/$sessionId",
        params: { taskId: target.taskId, sessionId: target.sessionId },
      });
      return;
    }
    request({
      taskId: target.taskId,
      path: target.path,
      threadId: target.threadId,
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
