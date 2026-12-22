import type { StepTarget, TaskRun } from "@repo/sdk";

export function itemPlayedAt(
  runs: readonly TaskRun[],
  { runId, seq }: { runId: string; seq: number },
): StepTarget | null {
  const steps =
    [
      ...runs,
      ...runs.flatMap((run) => run.steps.flatMap(({ sub }) => sub ?? [])),
    ].find((run) => run.runId === runId)?.steps ?? [];
  const first = steps.find((step) => step.seq === seq + 1);
  if (first?.item?.index !== 0 || first.variants !== null) return null;
  const items = steps.filter(
    (step) =>
      step.item !== null &&
      step.stepId === first.stepId &&
      step.seq === first.seq + step.item.index,
  );
  const shown =
    items.find(({ status }) => status === "failed") ?? items.at(-1) ?? first;
  return shown.target;
}
