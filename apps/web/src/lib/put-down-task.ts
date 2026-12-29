import type { QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";

import { orpc } from "~/lib/host";
import {
  memberTaskQuery,
  pickUpRepoQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { loadQuery } from "~/lib/load-query";
import { isPickedUp, takesNewSessions } from "~/lib/picked-up-task";

type TaskRoute = {
  context: { queryClient: QueryClient };
  params: { taskId: string };
};

type Listed =
  | { kind: "listed"; takesNewSessions: boolean }
  | { kind: "put-down"; archived: boolean }
  | { kind: "starting" }
  | { kind: "unknown" };

function startsNow(queryClient: QueryClient, taskId: string): boolean {
  return (
    queryClient.isMutating({
      mutationKey: orpc.team.pickUp.mutationKey(),
      predicate: ({ state }) =>
        typeof state.variables === "object" &&
        state.variables !== null &&
        "taskId" in state.variables &&
        state.variables.taskId === taskId,
    }) > 0
  );
}

function isOwnTask(queryClient: QueryClient, taskId: string): boolean {
  const task = queryClient
    .getQueryData(taskListQuery().queryKey)
    ?.tasks.find(({ id }) => id === taskId);
  return task !== undefined && !isPickedUp(task);
}

async function listedOf(
  queryClient: QueryClient,
  taskId: string,
): Promise<Listed> {
  if (startsNow(queryClient, taskId)) {
    return { kind: "starting" };
  }
  const reading = loadQuery(queryClient, {
    ...taskListQuery(),
    staleTime: Infinity,
  }).catch(() => null);
  if (isOwnTask(queryClient, taskId)) {
    return { kind: "listed", takesNewSessions: true };
  }
  const list = await reading;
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
  return memberTask === null
    ? { kind: "unknown" }
    : { kind: "put-down", archived: memberTask.task.archivedAt !== null };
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
  const { queryClient } = context;
  const listed = await listedOf(queryClient, params.taskId);
  if (listed.kind === "put-down") {
    if (listed.archived) {
      toMemberTask(params.taskId);
    }
    void queryClient.query(pickUpRepoQuery(params.taskId)).catch(() => null);
  }
  if (listed.kind === "listed" && !listed.takesNewSessions) {
    throw redirect({
      to: "/tasks/$taskId",
      params: { taskId: params.taskId },
      replace: true,
    });
  }
}
