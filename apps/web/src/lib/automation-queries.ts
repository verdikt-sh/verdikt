import type { FlowAsksInput, Occurrence } from "@repo/sdk";
import { keepPreviousData, skipToken } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

type RunCursor = Pick<Occurrence, "namedAt" | "id"> | null;

export const RUNS_PER_PAGE = 50;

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

export function schedulePreviewQuery(cron: string) {
  return orpc.automation.preview.queryOptions({
    input: { cron },
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
}

export function flowAsksQuery(input: FlowAsksInput | null) {
  return orpc.automation.flowAsks.queryOptions({ input: input ?? skipToken });
}
