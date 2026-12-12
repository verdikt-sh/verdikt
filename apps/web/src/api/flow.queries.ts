import type { FlowDetail, FlowGroup, FlowRun, FlowSummary } from "@repo/sdk";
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
  taskListQuery,
} from "~/lib/host-queries";
import { tellStepStartWaiting } from "~/lib/step-starts";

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
    void queryClient.invalidateQueries({
      queryKey: flowRunQuery(change.value.sessionId).queryKey,
    });
    if (change.value.stepStartWaiting) {
      tellStepStartWaiting(change.value.sessionId);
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
      rereads: orpc.flow.run.key(),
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
