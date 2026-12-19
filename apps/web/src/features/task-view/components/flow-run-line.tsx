import type { StepsOfRun, StepScriptRunRow, TaskRun } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Workflow } from "lucide-react";
import { useId, useState } from "react";

import { useCommentAuthor } from "~/api/comment.queries";
import { useStepsOfRun } from "~/api/flow.queries";
import { useScriptRuns } from "~/api/script.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import { StatusGlyph } from "~/components/status-glyph";
import { Button } from "~/components/ui/button";
import { RunSegments } from "~/features/task-view/components/run-segments";
import { StepRunList } from "~/features/task-view/components/step-run-list";
import { formatAge } from "~/lib/age";
import { MESSAGES } from "~/lib/messages";
import { statusLook } from "~/lib/run-status";
import { stepLink } from "~/lib/step-link";
import { runSummary, stepLines } from "~/lib/step-runs";

type FlowRunLineProps = {
  taskId: string;
  run: TaskRun;
  now: Date;
};

type Loaded = { loading: boolean; failed: boolean };

const NAMELESS_AUTHOR = "You";

function lastActiveAt(steps: StepsOfRun | null): string | null {
  const times =
    steps?.steps.flatMap((step) =>
      step.stepRuns.map((stepRun) => stepRun.endedAt ?? stepRun.startedAt),
    ) ?? [];
  return times.toSorted().at(-1) ?? steps?.startedAt ?? null;
}

function startedText(at: Date, now: Date): string {
  const age = formatAge(at, now);
  return /^\d/.test(age)
    ? `Started ${age} ago`
    : `Started ${age.toLocaleLowerCase("en")}`;
}

function byText(name: string | null): string {
  return name === null || name === NAMELESS_AUTHOR
    ? "by you"
    : `by ${name} (you)`;
}

function RunHeader({ steps, now }: { steps: StepsOfRun; now: Date }) {
  const author = useCommentAuthor();
  return (
    <p className="flex h-10 items-center justify-end border-t px-3 text-detail-muted">
      {[
        `${startedText(new Date(steps.startedAt), now)} ${byText(author?.name ?? null)}`,
        steps.base === null ? "local version" : `base ${steps.base}`,
      ].join(" · ")}
    </p>
  );
}

function RunPanel({
  taskId,
  run,
  read,
  scripts,
  now,
}: {
  taskId: string;
  run: TaskRun;
  read: Loaded & { steps: StepsOfRun | null };
  scripts: Loaded & { runs: readonly StepScriptRunRow[] };
  now: Date;
}) {
  if (read.loading || scripts.loading) {
    return <LoadingIndicator />;
  }
  if (read.failed || scripts.failed) {
    return (
      <p className="border-t px-3 py-2 text-body-muted">
        {MESSAGES["FLOW_RUN.STEPS_NOT_LOADED"].text}
      </p>
    );
  }
  if (read.steps === null) {
    return null;
  }
  return (
    <>
      <RunHeader steps={read.steps} now={now} />
      <StepRunList
        taskId={taskId}
        lines={stepLines(read.steps, scripts.runs)}
        current={statusLook(run.status).over ? null : run.stepIndex}
        now={now}
      />
    </>
  );
}

export function FlowRunLine({ taskId, run, now }: FlowRunLineProps) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const read = useStepsOfRun(run.runId);
  const scripts = useScriptRuns(run.runId);
  const { steps } = read;
  const summary = runSummary(run, steps);
  const live = run.status === "running";
  const at = lastActiveAt(steps);
  return (
    <section aria-label="Flow run" className="mt-6 rounded-lg border">
      <div className="flex h-12 items-center gap-2 pr-2">
        <Button
          variant="file-row"
          size="file-row"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => {
            setExpanded(!expanded);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowRight") setExpanded(true);
            if (event.key === "ArrowLeft") setExpanded(false);
          }}
          className="group/run h-full min-w-0 flex-1"
        >
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-100 group-aria-expanded/run:rotate-90"
          />
          <Workflow aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="shrink-0 font-mono">/{run.flowName}</span>
          <RunSegments run={run} />
          <StatusGlyph status={statusLook(run.status).glyph} />
          <span className="min-w-0 truncate text-detail-muted">
            {summary.text}
          </span>
          {summary.place !== null && (
            <>
              <span aria-hidden="true" className="text-detail-muted">
                ·
              </span>
              <span className="shrink-0 text-detail-muted">
                {summary.place}
              </span>
            </>
          )}
        </Button>
        <span className="shrink-0 text-detail-muted tabular-nums">
          <span className="sr-only">Last activity </span>
          {live ? "now" : at === null ? "" : formatAge(new Date(at), now)}
        </span>
        {summary.open !== null && (
          <Button asChild variant="outline" size="sm">
            <Link {...stepLink(taskId, summary.open)}>Open step</Link>
          </Button>
        )}
      </div>
      <div id={listId} hidden={!expanded}>
        {expanded && (
          <RunPanel
            taskId={taskId}
            run={run}
            read={read}
            scripts={scripts}
            now={now}
          />
        )}
      </div>
    </section>
  );
}
