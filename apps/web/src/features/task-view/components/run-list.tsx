import type { TaskRun } from "@repo/sdk";
import type { PlayedRun, RunCodeAt } from "@repo/sdk/checkpoint";
import { useState } from "react";

import { useTaskCost } from "~/api/cost.queries";
import { useRunCodeCounts, useRunCodes } from "~/api/run-code.queries";
import { PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { RunCodeDialog } from "~/features/task-view/components/run-code-dialog";
import { RunRow } from "~/features/task-view/components/run-row";
import { WorkFromDialog } from "~/features/task-view/components/work-from-dialog";
import { formatCount } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { playedRunKeyOf, playedRunsOf, type TitledRun } from "~/lib/played-run";
import { runAmount } from "~/lib/task-amount";

type Opened = {
  kind: "code" | "work-from";
  run: TitledRun;
  against: PlayedRun | null;
  opener: HTMLElement | null;
};

type Codes = ReadonlyMap<string, RunCodeAt>;

function isKept(code: RunCodeAt | undefined): code is RunCodeAt {
  return code !== undefined && code.source !== null;
}

function thereOf(runs: readonly TitledRun[], codes: Codes): TitledRun | null {
  return runs.find(({ key }) => codes.get(key)?.source === "worktree") ?? null;
}

function comparedOf(
  runs: readonly TitledRun[],
  codes: Codes,
): TitledRun | null {
  return (
    thereOf(runs, codes) ??
    runs.findLast(({ key }) => isKept(codes.get(key))) ??
    null
  );
}

export function RunList({
  taskId,
  runs,
}: {
  taskId: string;
  runs: readonly TaskRun[];
}) {
  const { data, loading, failed } = useRunCodes(taskId);
  if (!loading && !failed && data === null) return null;
  const codes = data?.runs ?? [];
  const played = playedRunsOf(runs, codes);
  if (played.length < 2) return null;
  return (
    <PlayedRuns
      taskId={taskId}
      runs={played}
      codes={new Map(codes.map((code) => [playedRunKeyOf(code), code]))}
      failed={failed}
    />
  );
}

function PlayedRuns({
  taskId,
  runs,
  codes,
  failed,
}: {
  taskId: string;
  runs: readonly TitledRun[];
  codes: Codes;
  failed: boolean;
}) {
  const counts = useRunCodeCounts(taskId);
  const cost = useTaskCost(taskId);
  const [opened, setOpened] = useState<Opened | null>(null);
  const counted = new Map(
    counts.data?.runs.map((count) => [playedRunKeyOf(count), count]),
  );
  const compared = comparedOf(runs, codes);
  const close = () => {
    setOpened(null);
  };
  const compare = (key: string, opener: HTMLElement | null) => {
    const [older, newer] = runs.filter(
      (run) => run.key === key || run.key === compared?.key,
    );
    if (older !== undefined && newer !== undefined) {
      const { runId, beforeRestart } = older;
      setOpened({
        kind: "code",
        run: newer,
        against: { runId, beforeRestart },
        opener,
      });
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
        {failed && (
          <div className="mb-2">
            <ErrorLine
              id="runs-not-listed"
              text={MESSAGES["RUN_CODE.NOT_LISTED"].text}
            />
          </div>
        )}
        <ol className="divide-y overflow-hidden rounded-lg border">
          {runs.toReversed().map((run) => {
            const { key, title, runId, beforeRestart } = run;
            const code = codes.get(key);
            const isComparable = key !== compared?.key && isKept(code);
            return (
              <RunRow
                key={key}
                title={title}
                amount={beforeRestart === null ? runAmount(cost, runId) : null}
                code={code ?? null}
                counts={counted.get(key) ?? null}
                uncounted={!counts.loading && !counted.has(key)}
                comparedWith={isComparable ? (compared?.title ?? null) : null}
                onSee={(opener) => {
                  setOpened({ kind: "code", run, against: null, opener });
                }}
                onCompare={(opener) => {
                  compare(key, opener);
                }}
                onWorkFrom={(opener) => {
                  setOpened({ kind: "work-from", run, against: null, opener });
                }}
              />
            );
          })}
        </ol>
      </PageSection>
      {opened?.kind === "code" && (
        <RunCodeDialog
          taskId={taskId}
          run={opened.run}
          against={opened.against}
          branch={codes.get(opened.run.key)?.branch ?? null}
          others={runs
            .filter(
              ({ key }) => key !== opened.run.key && isKept(codes.get(key)),
            )
            .toReversed()}
          returnFocusTo={opened.opener}
          onAgainst={(against) => {
            setOpened({ ...opened, against });
          }}
          onClose={close}
        />
      )}
      {opened?.kind === "work-from" && (
        <WorkFromDialog
          taskId={taskId}
          run={opened.run}
          code={codes.get(opened.run.key) ?? null}
          counts={counted.get(opened.run.key) ?? null}
          there={thereOf(runs, codes)?.title ?? null}
          returnFocusTo={opened.opener}
          onClose={close}
        />
      )}
    </div>
  );
}
