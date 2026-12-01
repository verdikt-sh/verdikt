import type { QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";

import { memberTaskQuery, taskListQuery } from "~/lib/host-queries";
import { loadQuery } from "~/lib/load-query";

async function isPutDown(
  queryClient: QueryClient,
  taskId: string,
): Promise<boolean> {
  const list = await loadQuery(queryClient, {
    ...taskListQuery(),
    staleTime: Infinity,
  }).catch(() => null);
  if (list === null || list.tasks.some(({ id }) => id === taskId)) {
    return false;
  }
  const memberTask = await loadQuery(
    queryClient,
    memberTaskQuery(taskId),
  ).catch(() => null);
  return memberTask !== null;
}

export async function leavePutDownTask({
  context,
  params,
}: {
  context: { queryClient: QueryClient };
  params: { taskId: string };
}): Promise<void> {
  if (await isPutDown(context.queryClient, params.taskId)) {
    throw redirect({
      to: "/board/tasks/$taskId",
      params: { taskId: params.taskId },
      replace: true,
    });
  }
}
