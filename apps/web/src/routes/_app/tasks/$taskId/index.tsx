import { createFileRoute } from "@tanstack/react-router";

import { taskCostQuery } from "~/lib/cost-queries";
import {
  documentListQuery,
  leftConflictQuery,
  putBackQuery,
  worktreePresenceQuery,
} from "~/lib/host-queries";
import { leavePutDownTask } from "~/lib/put-down-task";
import {
  taskViewSearchMiddlewares,
  validateTaskViewSearch,
} from "~/lib/task-view-search";

export const Route = createFileRoute("/_app/tasks/$taskId/")({
  validateSearch: validateTaskViewSearch,
  search: { middlewares: taskViewSearchMiddlewares },
  shouldReload: false,
  beforeLoad: ({ context, params }) => leavePutDownTask({ context, params }),
  loader: ({ context, params }) => {
    void context.queryClient
      .query(documentListQuery(params.taskId))
      .catch(() => null);
    void context.queryClient
      .query(worktreePresenceQuery(params.taskId))
      .catch(() => null);
    void context.queryClient
      .query(leftConflictQuery(params.taskId))
      .catch(() => null);
    void context.queryClient
      .query(putBackQuery(params.taskId))
      .catch(() => null);
    void context.queryClient
      .query(taskCostQuery(params.taskId))
      .catch(() => null);
  },
});
