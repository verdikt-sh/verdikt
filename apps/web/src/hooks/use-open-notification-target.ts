import type { NotificationTarget } from "@repo/sdk/notification";
import { useRouter } from "@tanstack/react-router";

import { useCommentViewActions } from "~/hooks/use-comment-view";
import { handPanelTo } from "~/lib/panel-owner";
import {
  cleared,
  PANEL_KEYS,
  type PanelSearch,
  withTab,
} from "~/lib/panel-search";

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
    const owned = handPanelTo(target.taskId);
    await router.navigate({
      to: target.memberTask ? "/board/tasks/$taskId" : "/tasks/$taskId",
      params: { taskId: target.taskId },
      search: <Search extends PanelSearch>(previous: Search) =>
        withTab(owned ? previous : { ...previous, ...cleared(PANEL_KEYS) }, {
          path: target.path,
        }),
    });
  };
}
