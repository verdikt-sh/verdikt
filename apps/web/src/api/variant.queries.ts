import type { ChoiceSuspension, ScriptDiff, TaskRun } from "@repo/sdk";
import type {
  LeftConflict,
  VariantChanges,
  VariantCompareInput,
  VariantDirInput,
  VariantFileDiffInput,
} from "@repo/sdk/variant";
import { skipToken, useQuery } from "@tanstack/react-query";

import { useTaskRuns } from "~/api/flow.queries";
import { orpc } from "~/lib/host";
import { flowRunStepQuery, leftConflictQuery } from "~/lib/host-queries";

export type ChoiceVariant = ChoiceSuspension["variants"][number];

type Read<Data> = { data: Data | null; loading: boolean; failed: boolean };

const NO_VARIANTS: readonly ChoiceVariant[] = [];

function readOf<Data>(query: {
  data: Data | null | undefined;
  isPending: boolean;
  isError: boolean;
}): Read<Data> {
  return {
    data: query.data ?? null,
    loading: query.isPending,
    failed: query.isError,
  };
}

function heldStepOf(
  runs: readonly TaskRun[],
): { runId: string; seq: number } | null {
  for (const run of runs) {
    const held = run.steps.find((step) => step.status === "suspended");
    if (held !== undefined) return { runId: run.runId, seq: held.seq };
  }
  return null;
}

export function useStepVariants(taskId: string): readonly ChoiceVariant[] {
  const held = heldStepOf(useTaskRuns(taskId === "" ? [] : [taskId]));
  const read = useQuery({
    ...flowRunStepQuery(held?.runId ?? "", held?.seq ?? 0),
    enabled: held !== null,
  });
  const suspension = read.data?.run.suspension ?? null;
  return suspension?.kind === "choice" ? suspension.variants : NO_VARIANTS;
}

export function useLeftConflict(taskId: string): LeftConflict | null {
  return useQuery(leftConflictQuery(taskId)).data ?? null;
}

export function useVariantChanges(
  input: VariantDirInput | null,
): Read<VariantChanges> {
  return readOf(
    useQuery(
      orpc.variant.changes.queryOptions({
        input: input ?? skipToken,
        staleTime: Infinity,
      }),
    ),
  );
}

export function useVariantFileDiff(
  input: VariantFileDiffInput | null,
): Read<ScriptDiff> {
  return readOf(
    useQuery(
      orpc.variant.fileDiff.queryOptions({
        input: input ?? skipToken,
        staleTime: Infinity,
      }),
    ),
  );
}

export function useVariantCompare(
  input: VariantCompareInput | null,
): Read<ScriptDiff> {
  return readOf(
    useQuery(
      orpc.variant.compare.queryOptions({
        input: input ?? skipToken,
        staleTime: Infinity,
      }),
    ),
  );
}
