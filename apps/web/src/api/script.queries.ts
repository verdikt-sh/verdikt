import type { StepScriptRunRow } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { scriptRunsQuery } from "~/lib/host-queries";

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
