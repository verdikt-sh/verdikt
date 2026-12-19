import type {
  FlowDetail,
  FlowGroup,
  FlowRun,
  FlowRunStepRead,
  FlowSummary,
  StepTarget,
  TaskRun,
} from "@repo/sdk";
import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import {
  flowGroupsQuery,
  flowListQuery,
  flowQuery,
  flowRunQuery,
  flowRunStepQuery,
  taskListQuery,
  taskRunsQuery,
} from "~/lib/host-queries";
import { tellStepStartWaiting } from "~/lib/step-starts";

const NO_RUNS: readonly TaskRun[] = [];

export function useFlows(repoId: string | null): {
  flows: FlowSummary[];
  reread: () => void;
} {
  const query = useQuery({ ...flowListQuery(repoId), retryOnMount: false });
  return {
    flows: query.data?.flows ?? [],
    reread: () => {
      if (repoId !== null) {
        void query.refetch();
      }
    },
  };
}

export function useFlowGroups(): {
  groups: FlowGroup[] | null;
  failed: boolean;
} {
  const query = useQuery(flowGroupsQuery());
  return { groups: query.data?.groups ?? null, failed: query.isError };
}

export function useFlow(id: string): {
  flow: FlowDetail | null;
  loading: boolean;
  failed: boolean;
} {
  const query = useQuery(flowQuery(id));
  return {
    flow: query.data ?? null,
    loading: query.isPending,
    failed: query.isError,
  };
}

export function useFlowRun(sessionId: string): FlowRun | null {
  return useQuery(flowRunQuery(sessionId)).data ?? null;
}

export function useFlowRunStep({
  runId,
  seq,
}: {
  runId: string;
  seq: number;
}): { step: FlowRunStepRead; loading: boolean; failed: boolean } {
  const query = useQuery(flowRunStepQuery(runId, seq));
  return {
    step: query.data ?? null,
    loading: query.isPending,
    failed: query.isError,
  };
}

export function useTaskRuns(taskIds: readonly string[]): readonly TaskRun[] {
  return (
    useQuery({ ...taskRunsQuery(taskIds), enabled: taskIds.length > 0 }).data
      ?.runs ?? NO_RUNS
  );
}

export function useFlowRunAt(target: StepTarget): FlowRun | null {
  const bySession = useQuery({
    ...flowRunQuery(target.kind === "session" ? target.sessionId : ""),
    enabled: target.kind === "session",
  });
  const byStep = useQuery({
    ...flowRunStepQuery(
      target.kind === "step" ? target.runId : "",
      target.kind === "step" ? target.seq : 0,
    ),
    enabled: target.kind === "step",
  });
  if (target.kind === "session") {
    return bySession.data ?? null;
  }
  return byStep.data?.run ?? null;
}

async function follow(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const runs = await orpc.flow.watchRuns.call(undefined, { signal });
  for (;;) {
    const change = await runs.next();
    if (change.done === true) {
      return;
    }
    await queryClient.invalidateQueries({
      queryKey: taskListQuery().queryKey,
    });
    const { sessionId, stepStartWaiting } = change.value;
    if (sessionId !== null) {
      void queryClient.invalidateQueries({
        queryKey: flowRunQuery(sessionId).queryKey,
      });
    }
    void queryClient.invalidateQueries({ queryKey: orpc.flow.runStep.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.flow.taskRuns.key() });
    if (sessionId !== null && stepStartWaiting) {
      tellStepStartWaiting(sessionId);
    }
  }
}

export function useFlowRunFeed(): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "flow runs",
      signal: stop.signal,
      follow: (signal) => follow(queryClient, signal),
      rereads: orpc.flow.key(),
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient]);
}

function rereadCatalog(queryClient: QueryClient): void {
  for (const queryKey of [
    orpc.flow.groups.key(),
    orpc.flow.get.key(),
    orpc.flow.list.key(),
    orpc.skill.list.key(),
  ]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

async function followCatalog(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const changes = await orpc.flow.watchCatalog.call(undefined, { signal });
  for (;;) {
    const change = await changes.next();
    if (change.done === true) {
      return;
    }
    rereadCatalog(queryClient);
  }
}

export function useFlowCatalogFeed(): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "flow catalog",
      signal: stop.signal,
      follow: (signal) => followCatalog(queryClient, signal),
      rereads: orpc.flow.key(),
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient]);
}
