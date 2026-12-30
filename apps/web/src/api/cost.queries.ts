import type {
  CostChoices,
  CostReport,
  CostReportInput,
  CostScope,
  TaskCost,
} from "@repo/sdk";
import {
  keepPreviousData,
  type QueryClient,
  useQueries,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";

import { useHostFeed } from "~/hooks/use-host-feed";
import { taskCostQuery } from "~/lib/cost-queries";
import { orpc } from "~/lib/host";

const FRESH_MS = 5_000;

async function follow(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const changes = await orpc.cost.watchChanges.call(undefined, { signal });
  for await (const { revision } of changes) {
    if (revision >= 0) {
      await queryClient.invalidateQueries({ queryKey: orpc.cost.key() });
    }
  }
}

export function useCostFeed(): void {
  const queryClient = useQueryClient();
  useHostFeed({
    name: "cost changes",
    follow: (signal) => follow(queryClient, signal),
    rereads: orpc.cost.key(),
  });
}

export function useTaskCost(taskId: string): TaskCost | null {
  return useQuery(taskCostQuery(taskId)).data ?? null;
}

export function useCostReport(
  input: CostReportInput,
): UseQueryResult<CostReport> {
  return useQuery(
    orpc.cost.report.queryOptions({
      input,
      placeholderData: keepPreviousData,
    }),
  );
}

export function useCostReports(
  inputs: readonly CostReportInput[],
): (CostReport | undefined)[] {
  return useQueries({
    queries: inputs.map((input) => orpc.cost.report.queryOptions({ input })),
  }).map(({ data }) => data);
}

export function useReadCostReport(): (input: CostReportInput) => void {
  const queryClient = useQueryClient();
  return (input) => {
    void queryClient
      .query(orpc.cost.report.queryOptions({ input, staleTime: FRESH_MS }))
      .catch(() => null);
  };
}

export function useCostChoices(input: CostScope): UseQueryResult<CostChoices> {
  return useQuery(
    orpc.cost.choices.queryOptions({
      input,
      placeholderData: keepPreviousData,
    }),
  );
}
