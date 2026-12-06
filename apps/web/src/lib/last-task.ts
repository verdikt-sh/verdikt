import type { Task } from "@repo/sdk";
import type { QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";

import {
  preferencesQuery,
  serverQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { inSpace, type Space, spaceOf } from "~/lib/in-space";
import { loadQuery } from "~/lib/load-query";
import { type Place, rememberPlace } from "~/lib/recent-places";
import { firstInSidebar } from "~/lib/sidebar-sections";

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

function landingTaskOf(
  tasks: readonly Task[] | null,
  taskId: string | null,
): Task | null {
  const kept = tasks?.find((task) => task.id === taskId);
  return kept ?? firstInSidebar(tasks ?? []) ?? null;
}

async function tasksToLandOn(
  queryClient: QueryClient,
  space: Space,
): Promise<readonly Task[] | null> {
  return loadQuery(queryClient, {
    ...taskListQuery(),
    staleTime: Infinity,
  }).then(
    (list) => list.tasks.filter((task) => inSpace(task, space)),
    () => null,
  );
}

async function spaceToLandIn(queryClient: QueryClient): Promise<Space> {
  const [server, preferences] = await Promise.all([
    loadQuery(queryClient, { ...serverQuery(), staleTime: Infinity }).catch(
      () => null,
    ),
    loadQuery(queryClient, {
      ...preferencesQuery(),
      staleTime: Infinity,
    }).catch(() => null),
  ]);
  return spaceOf(preferences?.currentOrganisation, server?.connections);
}

export async function landOnLastTask({
  context,
}: {
  context: { queryClient: QueryClient };
}): Promise<never> {
  const space = await spaceToLandIn(context.queryClient);
  const tasks = await tasksToLandOn(context.queryClient, space);
  const lastTaskId = remembered(taskKey(space));
  const task = landingTaskOf(tasks, lastTaskId);
  const taskId = tasks === null ? lastTaskId : (task?.id ?? null);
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
