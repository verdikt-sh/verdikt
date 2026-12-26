import type { TaskRun } from "@repo/sdk";

import { capitalized } from "~/lib/capitalized";
import { runNumberLabel } from "~/lib/run-again";

type PlayedRun = Pick<TaskRun, "runId" | "number" | "numbered"> & {
  steps: readonly { sub: { runId: string } | null }[];
};

export function runTitlesOf(
  runs: readonly Pick<TaskRun, "runId" | "flowName" | "number">[],
): ReadonlyMap<string, string> {
  const flows = new Set(runs.map(({ flowName }) => flowName));
  return new Map(
    runs.map(({ runId, flowName, number }) => {
      const title = capitalized(runNumberLabel(number));
      return [runId, flows.size > 1 ? `${title} of /${flowName}` : title];
    }),
  );
}

export function flowRunSuffix(
  runs: readonly PlayedRun[],
  runId: string,
): string | null {
  const run = runs.find(
    (one) =>
      one.runId === runId || one.steps.some(({ sub }) => sub?.runId === runId),
  );
  return run?.numbered === true ? runNumberLabel(run.number) : null;
}
