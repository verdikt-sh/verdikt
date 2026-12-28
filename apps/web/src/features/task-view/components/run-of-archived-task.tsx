import type { StepsOfRun, SubFlowRun, TaskCost, TaskRun } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import {
  ChevronRight,
  Hand,
  Lock,
  type LucideIcon,
  SquareTerminal,
  Workflow,
} from "lucide-react";
import { useId, useState } from "react";

import { useAgentNames } from "~/api/agent.queries";
import { useTaskCost } from "~/api/cost.queries";
import { useStepsOfRun } from "~/api/flow.queries";
import { useScriptRuns } from "~/api/script.queries";
import { useKeptToolSteps } from "~/api/tool-question.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import { RowAmount } from "~/components/row-amount";
import { RunGlyph } from "~/components/run-glyph";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  LostConversations,
  type TaskConversations,
} from "~/features/task-view/components/lost-conversations";
import { RunSegments } from "~/features/task-view/components/run-segments";
import {
  type ArchivedStepKind,
  type ArchivedStepRow,
  archivedStepRows,
  keptOfRun,
  spentMs,
  subFlowsOf,
  subStepRows,
} from "~/features/task-view/lib/archived-steps";
import { archivedStepLink } from "~/lib/archived-link";
import { cn } from "~/lib/cn";
import { formatCount, formatDuration } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { runNumberLabel } from "~/lib/run-again";
import { runLook } from "~/lib/run-look";
import { failureClass } from "~/lib/run-status";
import { runSummary } from "~/lib/run-summary";
import { stepLines } from "~/lib/step-runs";
import { runAmount } from "~/lib/task-amount";

type RunOfArchivedTaskProps = {
  taskId: string;
  run: TaskRun;
  conversations: TaskConversations;
  openAtFirst: boolean;
};

type Spending = { cost: TaskCost | null };

const KINDS: Record<ArchivedStepKind, { Icon: LucideIcon; name: string }> = {
  session: { Icon: SquareTerminal, name: "Session" },
  log: { Icon: Lock, name: "Log" },
  approval: { Icon: Hand, name: "Approval" },
};

const LEVELS: Record<ArchivedStepRow["level"], string> = {
  step: "h-10 pl-3",
  run: "h-9 pl-13",
  sub: "h-9 pl-18",
};

function StepKindIcon({ kind }: { kind: ArchivedStepKind }) {
  const { Icon, name } = KINDS[kind];
  return (
    <span className="flex size-3.5 shrink-0 items-center justify-center text-muted-foreground">
      <Icon aria-hidden="true" className="size-3.5" />
      <span className="sr-only">{name}</span>
    </span>
  );
}

function StepRow({ taskId, row }: { taskId: string; row: ArchivedStepRow }) {
  const agentNameOf = useAgentNames();
  const className = cn(
    "flex items-center gap-3 border-t pr-3 text-item",
    LEVELS[row.level],
  );
  const failed = row.look === null ? null : failureClass(row.look);
  const content = (
    <>
      {row.number !== null && (
        <span className="w-4 shrink-0 text-right text-detail-muted tabular-nums">
          {formatCount(row.number)}
        </span>
      )}
      {row.kind !== null && <StepKindIcon kind={row.kind} />}
      <span className="max-w-1/2 shrink-0 truncate font-mono @lg:w-40">
        {row.name}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        {failed !== null && row.look !== null && <RunGlyph look={row.look} />}
        <span
          title={row.state}
          className={cn("min-w-0 truncate text-detail-muted", failed)}
        >
          {row.state}
        </span>
      </span>
      {row.agent !== null && (
        <span className="hidden shrink-0 @md:flex">
          <Badge variant="tag">{agentNameOf(row.agent)}</Badge>
        </span>
      )}
      <RowAmount amount={row.amount} />
      <span className="shrink-0 text-right text-detail-muted tabular-nums @md:w-14">
        {row.spentMs === null ? null : (
          <>
            <span className="sr-only">Took </span>
            {formatDuration(row.spentMs)}
          </>
        )}
      </span>
      <span className="flex size-3.5 shrink-0">
        {row.opens !== null && (
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 text-muted-foreground"
          />
        )}
      </span>
    </>
  );
  return row.opens === null ? (
    <div className={className}>{content}</div>
  ) : (
    <Link
      {...archivedStepLink(taskId, row.opens)}
      className={cn(
        className,
        "outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
      )}
    >
      {content}
    </Link>
  );
}

function NotLoaded() {
  return (
    <p className="border-t px-3 py-2 text-body-muted">
      {MESSAGES["FLOW_RUN.STEPS_NOT_LOADED"].text}
    </p>
  );
}

function PartlyHere({
  rows,
  conversations,
}: {
  rows: readonly ArchivedStepRow[];
  conversations: TaskConversations;
}) {
  return (
    <LostConversations
      of="run"
      losses={rows.map(({ lost }) => lost)}
      someOpen={rows.some(({ opens }) => opens?.target.kind === "session")}
      conversations={conversations}
      className="border-t px-3 py-2"
    />
  );
}

function SubSteps({
  taskId,
  stepId,
  sub,
  conversations,
  cost,
}: Spending & {
  taskId: string;
  stepId: string;
  sub: SubFlowRun;
  conversations: TaskConversations;
}) {
  const scripts = useScriptRuns(sub.runId);
  const tools = useKeptToolSteps({ taskId, runId: sub.runId });
  if (scripts.loading || tools.loading) return <LoadingIndicator />;
  if (scripts.failed || tools.failed) return <NotLoaded />;
  const rows = subStepRows(sub, {
    kept: keptOfRun(conversations.places.of, {
      scripts: scripts.runs,
      toolSteps: tools.seqs,
    }),
    cost,
  });
  return (
    <>
      <PartlyHere rows={rows} conversations={conversations} />
      <ul aria-label={`Sub-steps of ${stepId}`}>
        {rows.map((row) => (
          <li key={row.key}>
            <StepRow taskId={taskId} row={row} />
          </li>
        ))}
      </ul>
    </>
  );
}

function Steps({
  taskId,
  run,
  steps,
  conversations,
  cost,
}: Omit<RunOfArchivedTaskProps, "openAtFirst"> &
  Spending & { steps: StepsOfRun }) {
  const scripts = useScriptRuns(run.runId);
  const tools = useKeptToolSteps({ taskId, runId: run.runId });
  if (scripts.loading || tools.loading) return <LoadingIndicator />;
  if (scripts.failed || tools.failed) return <NotLoaded />;
  const kept = keptOfRun(conversations.places.of, {
    scripts: scripts.runs,
    toolSteps: tools.seqs,
  });
  const spent = { runId: run.runId, cost };
  const lines = stepLines({
    run: steps,
    scripts: scripts.runs,
    runSteps: run.steps,
  }).flatMap((line) => {
    const step = steps.steps[line.index];
    return step === undefined
      ? []
      : [{ line, step, rows: archivedStepRows({ step, line, kept, spent }) }];
  });
  return (
    <>
      <PartlyHere
        rows={lines.flatMap(({ rows }) => rows)}
        conversations={conversations}
      />
      <ol aria-label="Steps">
        {lines.map(({ line, step, rows }) => (
          <li key={line.id}>
            {rows.map((row) => (
              <StepRow key={row.key} taskId={taskId} row={row} />
            ))}
            {subFlowsOf(step, run.steps).map((sub) => (
              <SubSteps
                key={sub.runId}
                taskId={taskId}
                stepId={line.id}
                sub={sub}
                conversations={conversations}
                cost={cost}
              />
            ))}
          </li>
        ))}
      </ol>
    </>
  );
}

function runMs(steps: StepsOfRun | null): number | null {
  const ended = steps?.steps
    .flatMap(({ stepRuns }) => stepRuns)
    .flatMap(({ endedAt }) => endedAt ?? [])
    .toSorted()
    .at(-1);
  return steps === null || ended === undefined
    ? null
    : spentMs([{ startedAt: steps.startedAt, endedAt: ended }]);
}

export function ArchivedRun({
  taskId,
  run,
  conversations,
  openAtFirst,
}: RunOfArchivedTaskProps) {
  const [expanded, setExpanded] = useState(openAtFirst);
  const listId = useId();
  const cost = useTaskCost(taskId);
  const { steps, loading, failed } = useStepsOfRun(run.runId);
  const summary = runSummary(run, steps);
  const look = runLook(run);
  const took = runMs(steps);
  return (
    <section
      aria-label={
        run.numbered ? `Flow ${runNumberLabel(run.number)}` : "Flow run"
      }
      className="@container overflow-hidden rounded-lg border"
    >
      <div className="relative isolate flex h-12 items-center gap-3 pr-3">
        <Button
          variant="file-row-cover"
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
          className="group/run h-full min-w-0 flex-1 overflow-hidden"
        >
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-100 group-aria-expanded/run:rotate-90"
          />
          <Workflow aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate font-mono">/{run.flowName}</span>
          {run.numbered && (
            <span className="shrink-0 text-detail-muted">
              {runNumberLabel(run.number)}
            </span>
          )}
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
        </Button>
        <span className="pointer-events-none flex shrink-0">
          <RowAmount amount={runAmount(cost, run.runId)} />
        </span>
        {took !== null && (
          <span className="pointer-events-none shrink-0 text-detail-muted tabular-nums">
            <span className="sr-only">Took </span>
            {formatDuration(took)}
          </span>
        )}
      </div>
      <div id={listId} hidden={!expanded}>
        {!expanded ? null : loading ? (
          <LoadingIndicator />
        ) : failed ? (
          <NotLoaded />
        ) : steps === null ? null : (
          <Steps
            taskId={taskId}
            run={run}
            steps={steps}
            conversations={conversations}
            cost={cost}
          />
        )}
      </div>
    </section>
  );
}
