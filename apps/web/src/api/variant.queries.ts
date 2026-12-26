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

export type OfferedVariant = Pick<ChoiceVariant, "label" | "rank" | "dir">;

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

function playedVariantsOf(runs: readonly TaskRun[]): OfferedVariant[] {
  const byDir = new Map<string, OfferedVariant>();
  for (const step of runs.flatMap((run) => run.steps)) {
    for (const { variants } of [step, ...(step.sub?.steps ?? [])]) {
      for (const { label, dir } of variants ?? []) {
        if (dir !== null) byDir.set(dir, { label, rank: null, dir });
      }
    }
  }
  return [...byDir.values()];
}

export function useStepVariants(taskId: string): readonly OfferedVariant[] {
  const runs = useTaskRuns(taskId === "" ? [] : [taskId]);
  const held = heldStepOf(runs);
  const read = useQuery({
    ...flowRunStepQuery(held?.runId ?? "", held?.seq ?? 0),
    enabled: held !== null,
  });
  const suspension = read.data?.run.suspension ?? null;
  const asked = suspension?.kind === "choice" ? suspension.variants : [];
  const askedDirs = new Set(asked.map(({ dir }) => dir));
  return [
    ...asked,
    ...playedVariantsOf(runs).filter(({ dir }) => !askedDirs.has(dir)),
  ];
}

export function useChosenSteps(taskId: string): ReadonlySet<string> | null {
  const runs = useTaskRuns(taskId === "" ? [] : [taskId]);
  if (runs.length === 0) return null;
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

export function useLeftConflict(taskId: string): LeftConflict | null {
  return useQuery(leftConflictQuery(taskId)).data ?? null;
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
