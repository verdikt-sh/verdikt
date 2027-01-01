import type {
  OutputRefreshAnswer,
  RefreshOutputInput,
  StepScriptRunRow,
} from "@repo/sdk";
import { type Query, useQuery, useQueryClient } from "@tanstack/react-query";

import { useWindowFocus } from "~/hooks/use-window-focus";
import {
  outputStateQuery,
  scriptRunsQuery,
  trustedReposQuery,
} from "~/lib/host-queries";

const NO_RUNS: readonly StepScriptRunRow[] = [];
const REREAD_ON_RETURN_MS = 2000;

function readLongEnoughAgo({ state }: Query): boolean {
  const readAt = Math.max(state.dataUpdatedAt, state.errorUpdatedAt);
  return Date.now() - readAt >= REREAD_ON_RETURN_MS;
}

export function useScriptRuns(runId: string): {
  runs: readonly StepScriptRunRow[];
  loading: boolean;
  failed: boolean;
} {
  const query = useQuery(scriptRunsQuery(runId));
  return {
    runs: query.data?.runs ?? NO_RUNS,
    loading: query.isPending,
    failed: query.isError,
  };
}

export function usePortRangeSize(): number | null {
  return useQuery(trustedReposQuery()).data?.portRangeSize ?? null;
}

export function useOutputState(
  input: RefreshOutputInput,
  { follows }: { follows: boolean },
): { answer: OutputRefreshAnswer | null; reread: () => void } {
  const queryClient = useQueryClient();
  const state = outputStateQuery(input);
  const query = useQuery({ ...state, enabled: follows });
  useWindowFocus(() => {
    if (!follows) return;
    void queryClient.refetchQueries(
      {
        queryKey: state.queryKey,
        exact: true,
        predicate: readLongEnoughAgo,
      },
      { cancelRefetch: false },
    );
  });
  return {
    answer: query.data?.answer ?? null,
    reread: () => {
      if (follows && query.isStale && !query.isFetching) void query.refetch();
    },
  };
}
