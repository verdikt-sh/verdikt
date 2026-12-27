import type {
  StepsOfRun,
  StepScriptRunRow,
  TaskCost,
  TaskRun,
} from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Workflow } from "lucide-react";
import { useEffect, useEffectEvent, useId, useState } from "react";

import { useCommentAuthor } from "~/api/comment.queries";
import { useTaskCost } from "~/api/cost.queries";
import { useRunPausing, useRunResuming } from "~/api/flow.mutations";
import { useFlowRunStep, useStepsOfRun } from "~/api/flow.queries";
import { useScriptRuns } from "~/api/script.queries";
import { FlowRunMenu } from "~/components/app-shell/flow-run-menu";
import { LoadingIndicator } from "~/components/loading-indicator";
import { RowAmount } from "~/components/row-amount";
import { RunGlyph } from "~/components/run-glyph";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { RunSegments } from "~/features/task-view/components/run-segments";
import { StepRunList } from "~/features/task-view/components/step-run-list";
import { useStepsOpen } from "~/features/task-view/hooks/use-steps-open";
import { useCloseWithin } from "~/hooks/use-close";
import { useResumeFlow } from "~/hooks/use-resume-flow";
import { useShortcut } from "~/hooks/use-shortcut";
import { useTaskAutomation } from "~/hooks/use-task-automation";
import { formatAge } from "~/lib/age";
import { cn } from "~/lib/cn";
import { sourceNameOf } from "~/lib/flow-launch-from";
import {
  type FlowView,
  readFlowView,
  writeFlowView,
} from "~/lib/flow-view-storage";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { MESSAGES } from "~/lib/messages";
import { pausedRunOf, resumableRunOf, runLook } from "~/lib/run-look";
import { failureClass, statusLook } from "~/lib/run-status";
import { runSummary } from "~/lib/run-summary";
import { stepLink } from "~/lib/step-link";
import { stepLines } from "~/lib/step-runs";
import { runAmount } from "~/lib/task-amount";
import type { GraphAsk } from "~/lib/task-view-search";

export type GraphAskProps = {
  graphAsk: GraphAsk | null;
  onGraphAsked: () => void;
};

type FlowRunLineProps = GraphAskProps & {
  taskId: string;
  run: TaskRun;
  now: Date;
};

type Loaded = { loading: boolean; failed: boolean };

type Viewing = {
  view: FlowView;
  byKeys: boolean;
  onViewChange: (view: FlowView) => void;
  picked: string | null;
  onPick: (step: string) => void;
};

const VIEWS = [
  { view: "list", label: "List", tooltip: "Show the steps as a list" },
  { view: "graph", label: "Graph", tooltip: "Show the flow as a graph" },
] as const;

const FlowGraphView = loadedComponent(
  loadedCode(
    () =>
      import("~/features/task-view/components/flow-graph-view").then(
        (module) => module.FlowGraphView,
      ),
    "flow graph",
  ),
  <LoadingIndicator />,
);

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

function ViewSwitch({ viewing }: { viewing: Viewing }) {
  return (
    <SegmentedControl size="label" aria-label="View" className="shrink-0">
      {VIEWS.map((item) => (
        <Tooltip key={item.view}>
          <TooltipTrigger asChild>
            <SegmentedControlItem
              size="label"
              aria-current={item.view === viewing.view ? "page" : undefined}
              onClick={() => {
                viewing.onViewChange(item.view);
              }}
            >
              {item.label}
            </SegmentedControlItem>
          </TooltipTrigger>
          <TooltipContent>
            {item.tooltip}{" "}
            {item.view !== viewing.view && (
              <ShortcutHint id="toggle-flow-graph" />
            )}
          </TooltipContent>
        </Tooltip>
      ))}
    </SegmentedControl>
  );
}

function RunHeader({
  steps,
  now,
  viewing,
}: {
  steps: StepsOfRun;
  now: Date;
  viewing: Viewing;
}) {
  const author = useCommentAuthor();
  return (
    <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t px-3 py-1.5">
      <ViewSwitch viewing={viewing} />
      <p className="min-w-0 text-detail-muted">
        {[
          `${startedText(new Date(steps.startedAt), now)} ${byText(author?.name ?? null)}`,
          steps.source === null ? null : sourceNameOf(steps.source),
        ]
          .filter((part) => part !== null)
          .join(" · ")}
      </p>
    </div>
  );
}

function RunPanel({
  taskId,
  run,
  read,
  scripts,
  now,
  cost,
  viewing,
}: {
  taskId: string;
  run: TaskRun;
  read: Loaded & { steps: StepsOfRun | null };
  scripts: Loaded & { runs: readonly StepScriptRunRow[] };
  now: Date;
  cost: TaskCost | null;
  viewing: Viewing;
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
  const lines = stepLines({
    run: read.steps,
    scripts: scripts.runs,
    runSteps: run.steps,
  });
  const current = statusLook(run.status).over ? null : run.stepIndex;
  return (
    <>
      <RunHeader steps={read.steps} now={now} viewing={viewing} />
      {viewing.view === "graph" ? (
        <FlowGraphView
          taskId={taskId}
          run={{
            runId: run.runId,
            seq: lastSeqOf(run),
            status: run.status,
          }}
          steps={read.steps}
          runSteps={run.steps}
          lines={lines}
          current={current}
          now={now}
          focusOnShow={viewing.byKeys}
          picked={viewing.picked}
          onPick={viewing.onPick}
        />
      ) : (
        <StepRunList
          taskId={taskId}
          runId={run.runId}
          runSteps={run.steps}
          steps={read.steps}
          lines={lines}
          current={current}
          now={now}
          cost={cost}
        />
      )}
    </>
  );
}

function useFlowView(taskId: string) {
  const [shown, setShown] = useState(() => ({
    taskId,
    view: readFlowView(taskId),
    byKeys: false,
  }));
  const current =
    shown.taskId === taskId
      ? shown
      : { taskId, view: readFlowView(taskId), byKeys: false };
  const show = (view: FlowView, byKeys: boolean): void => {
    writeFlowView(taskId, view);
    setShown({ taskId, view, byKeys });
  };
  const see = (view: FlowView, byKeys: boolean): void => {
    setShown({ taskId, view, byKeys });
  };
  return { view: current.view, byKeys: current.byKeys, show, see };
}

function ResumeButton({ taskId, runId }: { taskId: string; runId: string }) {
  const resumeFlow = useResumeFlow(taskId);
  const resuming = useRunResuming(runId);
  const pausing = useRunPausing(runId);
  return (
    <span className="flex shrink-0">
      <Button
        variant="outline"
        size="sm"
        disabled={resuming || pausing}
        onClick={() => {
          resumeFlow.resume(runId);
        }}
      >
        Resume
      </Button>
    </span>
  );
}

function lastSeqOf(run: TaskRun): number {
  return run.steps.at(-1)?.seq ?? 0;
}

function RunMenu({ run }: { run: TaskRun }) {
  const { step } = useFlowRunStep({ runId: run.runId, seq: lastSeqOf(run) });
  return (
    <FlowRunMenu
      taskId={run.taskId}
      run={{ ...run, parent: null }}
      flow={step?.run ?? null}
      resumable={resumableRunOf(run)}
    />
  );
}

function useShownRun(run: TaskRun): TaskRun {
  const pausing = useRunPausing(run.runId);
  return pausing ? { ...run, paused: true } : run;
}

function askKeyOf(ask: GraphAsk | null): string | null {
  return ask === null ? null : JSON.stringify(ask.step);
}

export function FlowRunLine({
  taskId,
  run: listed,
  now,
  graphAsk,
  onGraphAsked,
}: FlowRunLineProps) {
  const run = useShownRun(listed);
  const startedBy = useTaskAutomation(taskId);
  const opening = useStepsOpen(taskId, startedBy !== null && !run.numbered);
  const expanded = opening.open;
  const [picked, setPicked] = useState<string | null>(null);
  const [area, setArea] = useState<HTMLDivElement | null>(null);
  const listId = useId();
  const flowView = useFlowView(taskId);
  const askKey = askKeyOf(graphAsk);
  const [askSeen, setAskSeen] = useState<string | null>(null);
  if (askSeen !== askKey) {
    setAskSeen(askKey);
    if (graphAsk !== null) {
      opening.see();
      setPicked(graphAsk.step);
      flowView.see("graph", true);
    }
  }
  const asked = useEffectEvent(onGraphAsked);
  useEffect(() => {
    if (askKey !== null) {
      writeFlowView(taskId, "graph");
      asked();
    }
  }, [askKey, taskId]);
  const viewing: Viewing = {
    view: flowView.view,
    byKeys: flowView.byKeys,
    onViewChange: (view) => {
      flowView.show(view, false);
    },
    picked,
    onPick: setPicked,
  };
  useShortcut("toggle-flow-graph", () => {
    const open = expanded && flowView.view === "graph";
    opening.turn(true);
    flowView.show(open ? "list" : "graph", !open);
  });
  useCloseWithin(
    expanded && flowView.view === "graph" ? area : null,
    (event) => {
      event.preventDefault();
      flowView.show("list", false);
    },
  );
  const read = useStepsOfRun(run.runId);
  const scripts = useScriptRuns(run.runId);
  const cost = useTaskCost(taskId);
  const amount = runAmount(cost, run.runId);
  const { steps } = read;
  const summary = runSummary(run, steps);
  const look = runLook(run);
  const live = look.glyph === "working";
  const pausedRun = pausedRunOf(run);
  const at = lastActiveAt(steps);
  return (
    <section
      aria-label="Flow run"
      className="@container mt-6 rounded-lg border"
    >
      <div className="relative isolate flex h-12 items-center gap-2 pr-2">
        <Button
          variant="file-row-cover"
          size="file-row"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => {
            opening.turn(!expanded);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowRight") opening.turn(true);
            if (event.key === "ArrowLeft") opening.turn(false);
          }}
          className="group/run h-full min-w-0 flex-1 overflow-hidden"
        >
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-100 group-aria-expanded/run:rotate-90"
          />
          <Workflow aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="shrink-0 font-mono">/{run.flowName}</span>
          <span className="hidden shrink-0 @2xl:flex">
            <RunSegments
              index={run.stepIndex}
              count={run.stepCount}
              done={run.status === "success"}
              look={look}
            />
          </span>
          <RunGlyph look={look} />
          <span
            className={cn(
              "min-w-0 truncate text-detail-muted",
              failureClass(look),
            )}
          >
            {summary.text}
          </span>
          {summary.place !== null && (
            <>
              <span
                aria-hidden="true"
                className="hidden text-detail-muted @lg:inline"
              >
                ·
              </span>
              <span className="hidden shrink-0 text-detail-muted @lg:inline">
                {summary.place}
              </span>
            </>
          )}
        </Button>
        <span
          className={cn(
            "flex shrink-0",
            amount?.notKnown.length === 0 && "pointer-events-none",
          )}
        >
          <RowAmount amount={amount} />
        </span>
        <span className="pointer-events-none shrink-0 text-detail-muted tabular-nums">
          <span className="sr-only">Last activity </span>
          {live ? "now" : at === null ? "" : formatAge(new Date(at), now)}
        </span>
        {pausedRun !== null && (
          <ResumeButton taskId={taskId} runId={pausedRun} />
        )}
        {summary.answers !== null && (
          <Button asChild variant="outline" size="sm">
            <Link {...stepLink(taskId, summary.answers)}>Answer</Link>
          </Button>
        )}
        <RunMenu run={run} />
      </div>
      <div ref={setArea} id={listId} hidden={!expanded}>
        {expanded && (
          <RunPanel
            taskId={taskId}
            run={run}
            read={read}
            scripts={scripts}
            now={now}
            cost={cost}
            viewing={viewing}
          />
        )}
      </div>
    </section>
  );
}
