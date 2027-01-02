import type { TaskRuns } from "@repo/sdk";
import type { QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";

import { orpc } from "~/lib/host";
import {
  loadShownSpace,
  memberTaskQuery,
  pickUpRepoQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { variantSessionsOf } from "~/lib/left-variants";
import { loadQuery } from "~/lib/load-query";
import { isPickedUp, takesNewSessions } from "~/lib/picked-up-task";

type Place = { taskId: string; sessionId?: string; runId?: string };

type TaskRoute = {
  context: { queryClient: QueryClient };
  params: Place;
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

function sessionsShownAt(
  queryClient: QueryClient,
  { taskId, sessionId, runId }: Place,
): readonly string[] | null {
  if (sessionId !== undefined) {
    return [sessionId];
  }
  if (runId === undefined) {
    return [];
  }
  const runs = queryClient
    .getQueriesData<TaskRuns>({ queryKey: orpc.flow.taskRuns.key() })
    .flatMap(([, read]) => read?.runs ?? [])
    .filter((run) => run.taskId === taskId);
  return variantSessionsOf(runs, runId);
}

function holdsAllOf(queryClient: QueryClient, place: Place): boolean {
  const task = queryClient
    .getQueryData(taskListQuery().queryKey)
    ?.tasks.find(({ id }) => id === place.taskId);
  if (task === undefined || isPickedUp(task)) {
    return false;
  }
  const held = new Set(task.sessions.map(({ id }) => id));
  return (
    sessionsShownAt(queryClient, place)?.every((id) => held.has(id)) ?? false
  );
}

async function listedOf(
  queryClient: QueryClient,
  place: Place,
): Promise<Listed> {
  const { taskId } = place;
  if (startsNow(queryClient, taskId)) {
    return { kind: "starting" };
  }
  const reading = loadQuery(queryClient, {
    ...taskListQuery(),
    staleTime: Infinity,
  }).catch(() => null);
  if (holdsAllOf(queryClient, place)) {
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
    memberTaskQuery(taskId, await loadShownSpace(queryClient)),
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
  const listed = await listedOf(context.queryClient, params);
  if (listed.kind === "put-down") {
    toMemberTask(params.taskId);
  }
}

export async function leaveTaskWithoutNewSession({
  context,
  params,
}: TaskRoute): Promise<void> {
  const { queryClient } = context;
  const listed = await listedOf(queryClient, params);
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
