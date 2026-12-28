import type { UnsentItem } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import type { ComponentProps } from "react";

import { useCachedIsMyTask } from "~/api/task-list.queries";
import { useCommentViewActions } from "~/hooks/use-comment-view";
import { cleared, PANEL_KEYS } from "~/lib/panel-search";
import { awaitArrival, linkedPanel } from "~/lib/task-panels";

type UnsentLinkProps = Omit<
  ComponentProps<"a">,
  "href" | "target" | "onClick"
> & {
  item: UnsentItem;
};

export function opensSomewhere({ kind, taskId, deleted }: UnsentItem): boolean {
  return !deleted && (taskId !== null || kind === "automation");
}

export function UnsentLink({ item, ...props }: UnsentLinkProps) {
  const { request } = useCommentViewActions();
  const mine = useCachedIsMyTask(item.taskId);
  const { taskId, path, threadId, kind, rowId } = item;
  if (kind === "automation" && opensSomewhere(item)) {
    return (
      <Link
        {...props}
        to="/automations/$automationId"
        params={{ automationId: rowId }}
      />
    );
  }
  if (taskId === null || !opensSomewhere(item)) {
    return <>{props.children}</>;
  }
  const to = mine ? "/tasks/$taskId" : "/board/tasks/$taskId";
  if (path === null) {
    return <Link {...props} to={to} params={{ taskId }} />;
  }
  return (
    <Link
      {...props}
      to={to}
      params={{ taskId }}
      search={{ ...cleared(PANEL_KEYS), ...linkedPanel(taskId, path) }}
      onClick={() => {
        if (threadId !== null && kind !== "resolution") {
          request({
            taskId,
            path,
            threadId,
            commentId: kind === "comment" ? rowId : null,
          });
        }
        awaitArrival({ taskId, path });
      }}
    />
  );
}
