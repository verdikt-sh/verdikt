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
import { useHostFeed } from "~/hooks/use-host-feed";
import { invalidateArchived } from "~/lib/archived-queries";
import { rereadRuns } from "~/lib/automation-cache";
import {
  automationListQuery,
  automationQuery,
  automationRunQuery,
  automationRunsQuery,
  flowAsksQuery,
  runsOfTasksQuery,
  runOfTaskQuery,
  schedulePreviewQuery,
} from "~/lib/automation-queries";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";
import { forgetScriptRuns, withoutTask } from "~/lib/task-cache";

type RunOfTask = RunsOfTasks["runs"][number];

const NO_RUNS: readonly Occurrence[] = [];

const LOOKS_REREAD_MS = 60_000;

function looksByItself(detail: AutomationDetail | null | undefined): boolean {
  const automation = detail?.automation;
  return (
    automation?.enabled === true &&
    automation.runsHere &&
    automation.reading?.stop === null
  );
}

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

export function useAutomation(
  id: string,
  { followsLooks = false }: { followsLooks?: boolean } = {},
): {
  detail: AutomationDetail | null;
  loading: boolean;
  failed: boolean;
  reread: () => void;
} {
  const query = useQuery({
    ...automationQuery(id),
    refetchInterval: ({ state }) =>
      followsLooks && looksByItself(state.data?.automation)
        ? LOOKS_REREAD_MS
        : false,
    refetchIntervalInBackground: false,
  });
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

export function useSchedulePreview(
  cron: string | null,
): SchedulePreview | null {
  return useQuery(schedulePreviewQuery(cron)).data ?? null;
}

export function useFlowAsks(input: FlowAsksInput | null): number | null {
  return useQuery(flowAsksQuery(input)).data?.step ?? null;
}

export function useRunOfTask(
  taskId: string | null,
): RunsOfTasks["runs"][number] | null | undefined {
  const { data, isError } = useQuery({
    ...runOfTaskQuery(taskId ?? ""),
    enabled: taskId !== null,
  });
  return data === undefined && !isError ? undefined : (data?.runs[0] ?? null);
}

function leaveTaskList(
  queryClient: QueryClient,
  taskIds: readonly string[],
): void {
  const { queryKey } = taskListQuery();
  queryClient.setQueryData(queryKey, (list) =>
    list === undefined ? list : taskIds.reduce(withoutTask, list),
  );
  for (const taskId of taskIds) {
    forgetScriptRuns(queryClient, taskId);
  }
  void queryClient.invalidateQueries({ queryKey });
}

async function follow(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const changes = await orpc.automation.watchChanges.call(undefined, {
    signal,
  });
  for await (const { automationId, archivedTaskIds } of changes) {
    if (archivedTaskIds.length > 0) {
      leaveTaskList(queryClient, archivedTaskIds);
      void invalidateArchived(queryClient);
    }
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
      queryKey: orpc.automation.archived.key(),
    });
    void queryClient.invalidateQueries({
      queryKey: orpc.automation.runsOfTasks.key(),
    });
    void rereadRuns(queryClient, automationId);
  }
}

export function useAutomationFeed(): void {
  const queryClient = useQueryClient();
  useHostFeed({
    name: "automations",
    follow: (signal) => follow(queryClient, signal),
    rereads: orpc.automation.key(),
  });
}

export function useShownTaskFeed(taskId: string | null): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected" || taskId === null) {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "shown task",
      signal: stop.signal,
      follow: async (signal) => {
        const shown = await orpc.automation.watchShownTask.call(
          { taskId },
          { signal },
        );
        let left = false;
        while (!left) {
          const { done } = await shown.next();
          left = done === true;
        }
      },
      rereads: orpc.automation.watchShownTask.key({ input: { taskId } }),
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient, taskId]);
}
