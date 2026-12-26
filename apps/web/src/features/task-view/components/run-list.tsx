import type { TaskRun } from "@repo/sdk";
import type { RunCodeAt } from "@repo/sdk/checkpoint";
import { useState } from "react";

import { useRunCodeCounts, useRunCodes } from "~/api/run-code.queries";
import { PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { RunCodeDialog } from "~/features/task-view/components/run-code-dialog";
import { RunRow } from "~/features/task-view/components/run-row";
import { formatCount } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { runTitlesOf } from "~/lib/run-title";

type Shown = {
  runId: string;
  against: string | null;
  opener: HTMLElement | null;
};

function isKept(code: RunCodeAt | undefined): code is RunCodeAt {
  return code !== undefined && code.source !== null;
}

function comparedOf(
  runs: readonly TaskRun[],
  codes: ReadonlyMap<string, RunCodeAt>,
): string | null {
  const kept = runs.filter(({ runId }) => isKept(codes.get(runId)));
  const there = kept.find(
    ({ runId }) => codes.get(runId)?.source === "worktree",
  );
  return there?.runId ?? kept.at(-1)?.runId ?? null;
}

export function RunList({
  taskId,
  runs,
}: {
  taskId: string;
  runs: readonly TaskRun[];
}) {
  const list = useRunCodes(taskId);
  const counts = useRunCodeCounts(taskId);
  const [shown, setShown] = useState<Shown | null>(null);
  if (!list.loading && !list.failed && list.data === null) return null;
  const codes = new Map(list.data?.runs.map((code) => [code.runId, code]));
  const counted = new Map(
    counts.data?.runs.map((count) => [count.runId, count]),
  );
  const titles = runTitlesOf(runs);
  const compared = comparedOf(runs, codes);
  const compare = (runId: string, opener: HTMLElement | null) => {
    const [older, newer] = runs.filter(
      (run) => run.runId === runId || run.runId === compared,
    );
    if (older !== undefined && newer !== undefined) {
      setShown({ runId: newer.runId, against: older.runId, opener });
    }
  };
  return (
    <div className="mt-7">
      <PageSection
        title="Runs"
        titleRole="heading"
        description={
          <span className="text-count-muted">{formatCount(runs.length)}</span>
        }
      >
        {list.failed && (
          <div className="mb-2">
            <ErrorLine
              id="runs-not-listed"
              text={MESSAGES["RUN_CODE.NOT_LISTED"].text}
            />
          </div>
        )}
        <ol className="divide-y overflow-hidden rounded-lg border">
          {runs.toReversed().map(({ runId }) => {
            const code = codes.get(runId);
            const isComparable =
              compared !== null && runId !== compared && isKept(code);
            return (
              <RunRow
                key={runId}
                title={titles.get(runId) ?? ""}
                code={code ?? null}
                counts={counted.get(runId) ?? null}
                uncounted={!counts.loading && !counted.has(runId)}
                comparedWith={
                  isComparable ? (titles.get(compared) ?? null) : null
                }
                onSee={(opener) => {
                  setShown({ runId, against: null, opener });
                }}
                onCompare={(opener) => {
                  compare(runId, opener);
                }}
              />
            );
          })}
        </ol>
      </PageSection>
      {shown !== null && (
        <RunCodeDialog
          taskId={taskId}
          runId={shown.runId}
          against={shown.against}
          branch={codes.get(shown.runId)?.branch ?? null}
          title={titles.get(shown.runId) ?? ""}
          others={runs
            .filter(
              ({ runId }) => runId !== shown.runId && isKept(codes.get(runId)),
            )
            .toReversed()
            .map(({ runId }) => ({ runId, title: titles.get(runId) ?? "" }))}
          returnFocusTo={shown.opener}
          onAgainst={(against) => {
            setShown({ ...shown, against });
          }}
          onClose={() => {
            setShown(null);
          }}
        />
      )}
    </div>
  );
}
