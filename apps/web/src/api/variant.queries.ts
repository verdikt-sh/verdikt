import type { ChoiceSuspension, ScriptDiff, TaskRun } from "@repo/sdk";
import type {
  LeftConflict,
  VariantFileDiffInput,
  VariantStepInput,
  VariantStepRead,
} from "@repo/sdk/variant";
import { skipToken, useQuery } from "@tanstack/react-query";

import { useTaskRuns } from "~/api/flow.queries";
import { orpc } from "~/lib/host";
import { flowRunStepQuery, leftConflictQuery } from "~/lib/host-queries";
import { stepOfVariants } from "~/lib/variant-step";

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
  const played = runs.flatMap((run) => [
    run,
    ...run.steps.flatMap((step) => step.sub ?? []),
  ]);
  for (const { runId, steps } of played) {
    const held = steps.find((step) => step.status === "suspended");
    if (held !== undefined) return { runId, seq: held.seq };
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

export function useChosenSteps(taskId: string): ReadonlySet<string> {
  const runs = useTaskRuns(taskId === "" ? [] : [taskId]);
  const chosen = new Set<string>();
  for (const step of runs.flatMap((run) => run.steps)) {
    for (const { variants } of [step, ...(step.sub?.steps ?? [])]) {
      const played = variants === null ? null : stepOfVariants(variants);
      if (variants === null || played === null) continue;
      if (variants.some(({ kept }) => kept !== null)) chosen.add(played);
      else chosen.delete(played);
    }
  }
  return chosen;
}

export function useVariantStep(
  input: VariantStepInput | null,
): Read<NonNullable<VariantStepRead>> {
  return readOf(
    useQuery(
      orpc.variant.step.queryOptions({
        input: input ?? skipToken,
        staleTime: 0,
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
