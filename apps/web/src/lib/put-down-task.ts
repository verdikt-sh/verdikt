import type { QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";

import { memberTaskQuery, taskListQuery } from "~/lib/host-queries";
import { loadQuery } from "~/lib/load-query";
import { takesNewSessions } from "~/lib/picked-up-task";

type TaskRoute = {
  context: { queryClient: QueryClient };
  params: { taskId: string };
};

type Listed =
  | { kind: "listed"; takesNewSessions: boolean }
  | { kind: "put-down" }
  | { kind: "unknown" };

async function listedOf(
  queryClient: QueryClient,
  taskId: string,
): Promise<Listed> {
  const list = await loadQuery(queryClient, {
    ...taskListQuery(),
    staleTime: Infinity,
  }).catch(() => null);
  if (list === null) {
    return { kind: "unknown" };
  }
  const task = list.tasks.find(({ id }) => id === taskId);
  if (task !== undefined) {
    return { kind: "listed", takesNewSessions: takesNewSessions(task) };
  }
  const memberTask = await loadQuery(
    queryClient,
    memberTaskQuery(taskId),
  ).catch(() => null);
  return memberTask === null ? { kind: "unknown" } : { kind: "put-down" };
}

function toMemberTask(taskId: string): never {
  throw redirect({
    to: "/board/tasks/$taskId",
    params: { taskId },
    replace: true,
  });
}

export async function leavePutDownTask({
  context,
  params,
}: TaskRoute): Promise<void> {
  const listed = await listedOf(context.queryClient, params.taskId);
  if (listed.kind === "put-down") {
    toMemberTask(params.taskId);
  }
}

export async function leaveTaskWithoutNewSession({
  context,
  params,
}: TaskRoute): Promise<void> {
  const listed = await listedOf(context.queryClient, params.taskId);
  if (listed.kind === "put-down") {
    toMemberTask(params.taskId);
  }
  if (listed.kind === "listed" && !listed.takesNewSessions) {
    throw redirect({
      to: "/tasks/$taskId",
      params: { taskId: params.taskId },
      replace: true,
    });
  }
}
