import type {
  OutputRefreshAnswer,
  RefreshOutputInput,
  StepScriptRunRow,
} from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import {
  outputStateQuery,
  scriptRunsQuery,
  trustedReposQuery,
} from "~/lib/host-queries";

const NO_RUNS: readonly StepScriptRunRow[] = [];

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
  const query = useQuery({ ...outputStateQuery(input), enabled: follows });
  return {
    answer: query.data?.answer ?? null,
    reread: () => {
      if (follows && query.isStale && !query.isFetching) void query.refetch();
    },
  };
}
