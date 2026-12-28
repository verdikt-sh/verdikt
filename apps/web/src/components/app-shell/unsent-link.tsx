import type { UnsentItem } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import type { ComponentProps } from "react";

import { useCachedIsMyTask } from "~/api/task-list.queries";
import { useCommentViewActions } from "~/hooks/use-comment-view";
import { cleared, PANEL_KEYS } from "~/lib/panel-search";
import { awaitArrival, linkedPanel } from "~/lib/task-panels";

type UnsentLinkProps = Omit<ComponentProps<"a">, "href" | "target"> & {
  item: UnsentItem;
};

export function opensSomewhere({ kind, taskId, deleted }: UnsentItem): boolean {
  return !deleted && (taskId !== null || kind === "automation");
}

export function UnsentLink({ item, onClick, ...props }: UnsentLinkProps) {
  const { request } = useCommentViewActions();
  const mine = useCachedIsMyTask(item.taskId);
  const { taskId, path, threadId, kind, rowId, deleted } = item;
  if (kind === "automation" && !deleted) {
    return (
      <Link
        {...props}
        to="/automations/$automationId"
        params={{ automationId: rowId }}
        onClick={onClick}
      />
    );
  }
  if (taskId === null || deleted) {
    return <Link {...props} to="/settings/organization" onClick={onClick} />;
  }
  const to = mine ? "/tasks/$taskId" : "/board/tasks/$taskId";
  if (path === null) {
    return <Link {...props} to={to} params={{ taskId }} onClick={onClick} />;
  }
  return (
    <Link
      {...props}
      to={to}
      params={{ taskId }}
      search={{ ...cleared(PANEL_KEYS), ...linkedPanel(taskId, path) }}
      onClick={(event) => {
        onClick?.(event);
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
