import type { Task, TaskList } from "@repo/sdk";
import type { QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";

import { automationListQuery } from "~/lib/automation-queries";
import { runTaskIdsOf } from "~/lib/automation-runs";
import { serverQuery, taskListQuery } from "~/lib/host-queries";
import { inSpace, type Space } from "~/lib/in-space";
import { loadQuery } from "~/lib/load-query";
import { type Place, rememberPlace } from "~/lib/recent-places";
import { firstInSidebar } from "~/lib/sidebar-sections";

type ListToLandOn = Pick<TaskList, "automationRuns" | "tasks">;

function taskKey(space: Space): string {
  return `verdikt:last-task:${space ?? "personal"}`;
}

function sessionKey(space: Space): string {
  return `verdikt:last-session:${space ?? "personal"}`;
}

function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function rememberLastPlace(place: Place, space: Space): void {
  rememberPlace(place);
  const { taskId, sessionId } = place;
  try {
    localStorage.setItem(taskKey(space), taskId);
    if (sessionId === null) {
      localStorage.removeItem(sessionKey(space));
    } else {
      localStorage.setItem(sessionKey(space), sessionId);
    }
  } catch {
    return;
  }
}

async function landingTaskOf(
  queryClient: QueryClient,
  {
    list,
    taskId,
    space,
  }: { list: ListToLandOn | null; taskId: string | null; space: Space },
): Promise<Task | null> {
  if (list === null) {
    return null;
  }
  const { tasks, automationRuns } = list;
  const kept = tasks.find((task) => task.id === taskId);
  if (kept !== undefined) {
    return kept;
  }
  const ran = new Set(automationRuns);
  const runTaskIds = tasks.some(({ id }) => ran.has(id))
    ? await loadQuery(queryClient, automationListQuery(space)).then(
        ({ automations }) => runTaskIdsOf(automations),
        () => [],
      )
    : [];
  return firstInSidebar(tasks, runTaskIds) ?? null;
}

async function listToLandOn(
  queryClient: QueryClient,
  space: Space,
): Promise<ListToLandOn | null> {
  return loadQuery(queryClient, {
    ...taskListQuery(),
    staleTime: Infinity,
  }).then(
    ({ tasks, automationRuns }) => ({
      tasks: tasks.filter((task) => inSpace(task, space)),
      automationRuns,
    }),
    () => null,
  );
}

async function spaceToLandIn(queryClient: QueryClient): Promise<Space> {
  const server = await loadQuery(queryClient, {
    ...serverQuery(),
    staleTime: Infinity,
  }).catch(() => null);
  return server?.shown ?? null;
}

export async function landOnLastTask({
  context,
}: {
  context: { queryClient: QueryClient };
}): Promise<never> {
  const space = await spaceToLandIn(context.queryClient);
  const list = await listToLandOn(context.queryClient, space);
  const lastTaskId = remembered(taskKey(space));
  const task = await landingTaskOf(context.queryClient, {
    list,
    taskId: lastTaskId,
    space,
  });
  const taskId = list === null ? lastTaskId : (task?.id ?? null);
  if (taskId === null) {
    throw redirect({ to: "/new-task", replace: true });
  }
  const lastSessionId = remembered(sessionKey(space));
  const session =
    task?.id === lastTaskId
      ? task.sessions.find((candidate) => candidate.id === lastSessionId)
      : undefined;
  if (session !== undefined) {
    throw redirect({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId, sessionId: session.id },
      replace: true,
    });
  }
  throw redirect({ to: "/tasks/$taskId", params: { taskId }, replace: true });
}
