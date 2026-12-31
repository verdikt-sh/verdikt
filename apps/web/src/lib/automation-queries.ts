import type { FlowAsksInput, Occurrence } from "@repo/sdk";
import {
  keepPreviousData,
  queryOptions,
  skipToken,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";

type RunCursor = Pick<Occurrence, "namedAt" | "id"> | null;

export const RUNS_PER_PAGE = 50;

const TASKS_PER_QUERY = 500;

function chunksOf(ids: readonly string[], size: number): string[][] {
  return Array.from({ length: Math.ceil(ids.length / size) }, (_, index) =>
    ids.slice(index * size, (index + 1) * size),
  );
}

export function automationListQuery(orgId: string | null) {
  return orpc.automation.list.queryOptions({
    input: { orgId },
    staleTime: Infinity,
  });
}

export function automationQuery(id: string) {
  return orpc.automation.get.queryOptions({ input: { id } });
}

export function automationRunsQuery(automationId: string) {
  const first: RunCursor = null;
  return orpc.automation.occurrences.infiniteOptions({
    input: (after: RunCursor) => ({
      automationId,
      after,
      limit: RUNS_PER_PAGE,
    }),
    initialPageParam: first,
    getNextPageParam: ({ next }) => next,
    staleTime: Infinity,
  });
}

export function automationRunQuery(id: string) {
  return orpc.automation.occurrence.queryOptions({ input: { id } });
}

export function runsOfTasksQuery(taskIds: readonly string[]) {
  const asked = taskIds.toSorted();
  return queryOptions({
    queryKey: [...orpc.automation.runsOfTasks.key(), "asked", asked],
    queryFn: async ({ signal }) => {
      const answers = await Promise.all(
        chunksOf(asked, TASKS_PER_QUERY).map((ids) =>
          orpc.automation.runsOfTasks.call({ taskIds: ids }, { signal }),
        ),
      );
      const runs = new Map(
        answers.flatMap((answer) =>
          answer.runs.map((run) => [run.taskId, run] as const),
        ),
      );
      return new Map(asked.map((id) => [id, runs.get(id) ?? null]));
    },
    enabled: asked.length > 0,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
}

export function runOfTaskQuery(taskId: string) {
  return orpc.automation.runsOfTasks.queryOptions({
    input: { taskIds: [taskId] },
    staleTime: Infinity,
  });
}

export function schedulePreviewQuery(cron: string | null) {
  return orpc.automation.preview.queryOptions({
    input: cron === null ? skipToken : { cron },
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
}

export function flowAsksQuery(input: FlowAsksInput | null) {
  return orpc.automation.flowAsks.queryOptions({ input: input ?? skipToken });
}
