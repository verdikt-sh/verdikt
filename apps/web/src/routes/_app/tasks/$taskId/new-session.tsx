import { createFileRoute } from "@tanstack/react-router";

import {
  flowListQuery,
  repoListQuery,
  skillListQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { leaveTaskWithoutNewSession } from "~/lib/put-down-task";
import { everyTask } from "~/lib/task-cache";

export const Route = createFileRoute("/_app/tasks/$taskId/new-session")({
  staticData: { rightPanel: false },
  beforeLoad: ({ context, params }) =>
    leaveTaskWithoutNewSession({ context, params }),
  loader: ({ context: { queryClient }, params: { taskId } }) => {
    const list = queryClient.getQueryData(taskListQuery().queryKey);
    const task =
      list === undefined
        ? undefined
        : everyTask(list).find(({ id }) => id === taskId);
    const repo = queryClient
      .getQueryData(repoListQuery().queryKey)
      ?.repos.find(({ name }) => name === task?.repoName);
    if (task !== undefined && repo !== undefined) {
      const start = { startRef: null, taskId };
      void queryClient.query(skillListQuery(repo.id, start)).catch(() => null);
      void queryClient.query(flowListQuery(repo.id, start)).catch(() => null);
    }
  },
});
