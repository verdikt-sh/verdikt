import type {
  Automation,
  AutomationDetail,
  FlowAsksInput,
  Occurrence,
  OccurrenceDetail,
  RunsOfTasks,
  SchedulePreview,
} from "@repo/sdk";
import {
  type QueryClient,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { rereadRuns } from "~/lib/automation-cache";
import {
  automationListQuery,
  automationQuery,
  automationRunQuery,
  automationRunsQuery,
  flowAsksQuery,
  runsOfTasksQuery,
  schedulePreviewQuery,
} from "~/lib/automation-queries";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";

type RunOfTask = RunsOfTasks["runs"][number];

const NO_RUNS: readonly Occurrence[] = [];

export function useAutomations(orgId: string | null): {
  automations: readonly Automation[] | null;
  failed: boolean;
  reread: () => void;
} {
  const query = useQuery(automationListQuery(orgId));
  return {
    automations: query.data?.automations ?? null,
    failed: query.isError,
    reread: () => {
      void query.refetch();
    },
  };
}

export function useAutomation(id: string): {
  detail: AutomationDetail | null;
  loading: boolean;
  failed: boolean;
  reread: () => void;
} {
  const query = useQuery(automationQuery(id));
  return {
    detail: query.data?.automation ?? null,
    loading: query.isPending,
    failed: query.isError,
    reread: () => {
      void query.refetch();
    },
  };
}

export function useAutomationRuns(automationId: string): {
  runs: readonly Occurrence[] | null;
  total: number;
  hasOlder: boolean;
  readingOlder: boolean;
  failed: boolean;
  readOlder: () => void;
  reread: () => void;
} {
  const query = useInfiniteQuery({
    ...automationRunsQuery(automationId),
    select: ({ pages }) => ({
      runs: pages.flatMap(({ occurrences }) => occurrences),
      total: pages[0]?.total ?? 0,
    }),
  });
  return {
    runs: query.data?.runs ?? (query.isPending ? null : NO_RUNS),
    total: query.data?.total ?? 0,
    hasOlder: query.hasNextPage,
    readingOlder: query.isFetchingNextPage,
    failed: query.isError,
    readOlder: () => {
      if (query.hasNextPage && !query.isFetching) {
        void query.fetchNextPage();
      }
    },
    reread: () => {
      void query.refetch();
    },
  };
}

export function useAutomationRun(id: string): {
  run: OccurrenceDetail | null;
  failed: boolean;
  reread: () => void;
} {
  const query = useQuery(automationRunQuery(id));
  return {
    run: query.data ?? null,
    failed: query.isError,
    reread: () => {
      void query.refetch();
    },
  };
}

export function useRunsOfTasks(
  taskIds: readonly string[],
): ReadonlyMap<string, RunOfTask | null> {
  const { data, isError } = useQuery(runsOfTasksQuery(taskIds));
  return data ?? new Map(isError ? taskIds.map((id) => [id, null]) : []);
}

export function useSchedulePreview(cron: string): SchedulePreview | null {
  return useQuery(schedulePreviewQuery(cron)).data ?? null;
}

export function useFlowAsks(input: FlowAsksInput | null): number | null {
  return useQuery(flowAsksQuery(input)).data?.step ?? null;
}

async function follow(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const changes = await orpc.automation.watchChanges.call(undefined, {
    signal,
  });
  for await (const { automationId } of changes) {
    void queryClient.invalidateQueries({
      queryKey: orpc.automation.list.key(),
    });
    void queryClient.invalidateQueries({
      queryKey: automationQuery(automationId).queryKey,
    });
    void queryClient.invalidateQueries({
      queryKey: orpc.automation.occurrence.key(),
    });
    void queryClient.invalidateQueries({
      queryKey: orpc.automation.runsOfTasks.key(),
    });
    void rereadRuns(queryClient, automationId);
  }
}

export function useAutomationFeed(): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "automations",
      signal: stop.signal,
      follow: (signal) => follow(queryClient, signal),
      rereads: orpc.automation.key(),
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient]);
}
