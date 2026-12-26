import type { TaskRun } from "@repo/sdk";
import type { PlayedRun, RunCodeAt } from "@repo/sdk/checkpoint";

import { formatCount } from "~/lib/format";
import { runTitlesOf } from "~/lib/run-title";

export type TitledRun = PlayedRun & { key: string; title: string };

export function playedRunKeyOf({ runId, beforeRestart }: PlayedRun): string {
  return beforeRestart === null ? runId : `${runId}#${String(beforeRestart)}`;
}

export function playedRunsOf(
  runs: readonly Pick<TaskRun, "runId" | "flowName" | "number">[],
  codes: readonly RunCodeAt[],
): TitledRun[] {
  const titles = runTitlesOf(runs);
  return runs.flatMap(({ runId }) => {
    const title = titles.get(runId) ?? "";
    const former = codes.flatMap(({ runId: of, beforeRestart }) =>
      of === runId && beforeRestart !== null
        ? [
            {
              runId,
              beforeRestart,
              key: playedRunKeyOf({ runId, beforeRestart }),
              title: `${title}, before restart ${formatCount(beforeRestart)}`,
            },
          ]
        : [],
    );
    return [...former, { runId, beforeRestart: null, key: runId, title }];
  });
}
