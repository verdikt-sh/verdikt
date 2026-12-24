import type { FlowRun, FlowRunStep, StepTarget } from "@repo/sdk";
import { Link, useNavigate } from "@tanstack/react-router";
import { Ellipsis, FastForward, Lock, Workflow } from "lucide-react";
import { type ReactNode, useState } from "react";

import { usePauseRun } from "~/api/flow.mutations";
import { useFlowRunAt, useStepsOfRun, useTaskRuns } from "~/api/flow.queries";
import { FlowEntryItems } from "~/components/flow-entry-items";
import { RestartRunDialog } from "~/components/restart-run-dialog";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { AttemptsRow } from "~/features/task-work/components/attempts-row";
import { HeldStepBanner } from "~/features/task-work/components/held-step-banner";
import { LaneBar } from "~/features/task-work/components/lane-bar";
import { RoundsMenu } from "~/features/task-work/components/rounds-menu";
import { RuledOutSubFlowBanner } from "~/features/task-work/components/ruled-out-sub-flow-banner";
import {
  RunAgainDialogs,
  RunAgainItems,
} from "~/features/task-work/components/run-again-menu";
import { StopRunDialog } from "~/features/task-work/components/stop-run-dialog";
import {
  stepCountOf,
  SubStepHeading,
} from "~/features/task-work/components/sub-step-heading";
import { SuspendedStepBanner } from "~/features/task-work/components/suspended-step-banner";
import { WaitingSubFlowBanner } from "~/features/task-work/components/waiting-sub-flow-banner";
import { useFollowsTheNextStep } from "~/features/task-work/hooks/use-follows-the-next-step";
import { useAdvanceFlow } from "~/hooks/use-advance-flow";
import { useRestartFrom } from "~/hooks/use-restart-from";
import { useResumeFlow } from "~/hooks/use-resume-flow";
import { useRunAgainFrom } from "~/hooks/use-run-again-from";
import { useShortcut } from "~/hooks/use-shortcut";
import {
  type FlowEntry,
  type FlowEntryId,
  flowEntriesOf,
  nextStepLabel,
  nextStepOffered,
  stepLabel,
  upcomingStepOf,
} from "~/lib/flow-entries";
import { shortSourceOf } from "~/lib/flow-launch-from";
import { formatCount } from "~/lib/format";
import { notifyFailure } from "~/lib/notify";
import {
  againOffered,
  isOver,
  isStepCut,
  pauseOffered,
  playedSteps,
  restartOffered,
  resumeOffered,
  retryOffered,
  stepName,
  stopOffered,
} from "~/lib/run-control";
import { isEarlierSession } from "~/lib/step-attempts";
import { stepLink } from "~/lib/step-link";
import { stepLines, stepState } from "~/lib/step-runs";
import { graphLink } from "~/lib/task-view-search";
import type { PhaseShown } from "~/lib/workflow-status";

type FlowStripProps = {
  taskId: string;
  target: StepTarget;
  offersNextStep: boolean;
  attempt?: number | null;
  phase?: PhaseShown | undefined;
};

const RUNS_AS_YOU = "Runs as you, with the network. Trust is its permission.";

function WithPrompt({
  step,
  children,
}: {
  step: FlowRunStep;
  children: ReactNode;
}) {
  if (step.kind === "script" || step.kind === "merge" || step.kind === "flow") {
    return children;
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>
        {step.kind === "ask"
          ? step.question
          : step.kind === "choose"
            ? (step.question ?? step.id)
            : step.prompt}
      </TooltipContent>
    </Tooltip>
  );
}

export function FlowStrip({
  taskId,
  target,
  offersNextStep,
  attempt = null,
  phase,
}: FlowStripProps) {
  const { run, next } = useFlowRunAt(target);
  const { advancing, advance } = useAdvanceFlow();
  const navigate = useNavigate();
  const runs = useTaskRuns([taskId]);
  const earlier =
    attempt !== null ||
    (target.kind === "session" && isEarlierSession(runs, target.sessionId));
  useFollowsTheNextStep({ taskId, target, next: earlier ? undefined : next });
  const canAdvance = offersNextStep && !earlier && target.kind === "session";
  const entries = flowEntriesOf({ taskId, flow: run, canAdvance });
  const onNext = (): void => {
    if (run !== null && canAdvance && target.kind === "session") {
      advance(target.sessionId, run);
    }
  };
  useShortcut("next-flow-step", onNext);
  useShortcut("toggle-flow-graph", () => {
    if (run !== null) {
      void navigate(graphLink(taskId, null));
    }
  });
  if (run === null) {
    return null;
  }
  const current = run.steps[run.stepIndex];
  return (
    <>
      {earlier ? null : <SuspendedStepBanner taskId={taskId} run={run} />}
      <section
        aria-label="Flow"
        className="flex h-header-row shrink-0 items-center gap-3 border-b px-4 text-row"
      >
        <Workflow
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
        <span className="flex min-w-48 flex-1 items-baseline gap-2">
          <SubStepHeading run={run} phase={phase} />
          {run.source !== null && (
            <span className="shrink-0 font-mono text-note-muted">
              {shortSourceOf(run.source)}
            </span>
          )}
        </span>
        {current?.kind === "script" ? <LogBadge /> : null}
        <RoundsMenu
          taskId={taskId}
          runId={run.runId}
          seq={run.seq}
          round={run.round}
        />
        <FlowProgress
          taskId={taskId}
          run={run}
          offersNextStep={canAdvance}
          advancing={advancing}
          onNext={onNext}
        />
        <FlowRunMenu
          taskId={taskId}
          run={run}
          entries={entries}
          onEntry={(id) => {
            if (id === "next-step") onNext();
          }}
        />
      </section>
      {earlier ? null : <HeldStepBanner taskId={taskId} run={run} />}
      {earlier || run.parent === null || !isOver(run.status) ? null : (
        <RuledOutSubFlowBanner taskId={taskId} parent={run.parent} />
      )}
      <WaitingSubFlowBanner taskId={taskId} runId={run.runId} />
      <LaneBar runId={run.runId} seq={run.seq} />
      <AttemptsRow
        taskId={taskId}
        runId={run.runId}
        seq={run.seq}
        attempt={attempt}
        sessionId={target.kind === "session" ? target.sessionId : null}
      />
    </>
  );
}

function FlowRunMenu({
  taskId,
  run,
  entries,
  onEntry,
}: {
  taskId: string;
  run: FlowRun;
  entries: readonly FlowEntry[];
  onEntry: (id: FlowEntryId) => void;
}) {
  const [restartAt, setRestartAt] = useState<number | null>(null);
  const restartFrom = useRestartFrom(taskId);
  const [stopping, setStopping] = useState(false);
  const pause = usePauseRun();
  const resumeFlow = useResumeFlow(taskId);
  const played = restartOffered(run.status) ? playedSteps(run) : [];
  const [again, setAgain] = useState<"ab" | "modified" | null>(null);
  const runAgain = useRunAgainFrom(taskId);
  const over = againOffered(run);
  return (
    <>
      <DropdownMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost-muted"
                size="icon-sm"
                aria-label="Flow actions"
              >
                <Ellipsis aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Flow actions</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-56">
          <FlowEntryItems menu="dropdown" entries={entries} onRun={onEntry} />
          <DropdownMenuSeparator />
          {pauseOffered(run) ? (
            <DropdownMenuItem
              onSelect={() => {
                void pause.mutateAsync({ runId: run.runId }).then(
                  ({ handled }) => {
                    if (!handled) {
                      notifyFailure(null, "FLOW.RUN_NOT_PAUSED");
                    }
                  },
                  (error: unknown) => {
                    notifyFailure(error, "FLOW.RUN_NOT_PAUSED");
                  },
                );
              }}
            >
              Pause flow
            </DropdownMenuItem>
          ) : null}
          {resumeOffered(run) ? (
            <DropdownMenuItem
              onSelect={() => {
                resumeFlow.resume(run.runId);
              }}
            >
              Resume flow
            </DropdownMenuItem>
          ) : null}
          {played.length > 0 ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                Restart from step…
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {played.map(({ index, step }) => (
                  <DropdownMenuItem
                    key={index}
                    onSelect={() => {
                      setRestartAt(index);
                    }}
                  >
                    {formatCount(index + 1)}. {stepName(step)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : null}
          {over ? (
            <RunAgainItems
              runId={run.runId}
              onPick={(kind) => {
                setAgain(kind);
              }}
            />
          ) : null}
          {stopOffered(run) ? (
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => {
                setStopping(true);
              }}
            >
              Stop flow…
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {restartAt === null ? null : (
        <RestartRunDialog
          flow={run}
          index={restartAt}
          restarting={restartFrom.restarting}
          onRestart={(args) => {
            restartFrom.restart(
              { runId: run.runId, index: restartAt, args },
              () => {
                setRestartAt(null);
              },
            );
          }}
          onClose={() => {
            setRestartAt(null);
          }}
        />
      )}
      {again === null ? null : (
        <RunAgainDialogs
          taskId={taskId}
          run={run}
          kind={again}
          starting={runAgain.starting}
          onStart={(input) => {
            runAgain.start(input, () => {
              setAgain(null);
            });
          }}
          onClose={() => {
            setAgain(null);
          }}
        />
      )}
      {runAgain.dialog}
      {stopping ? (
        <StopRunDialog
          taskId={taskId}
          flow={run}
          onClose={() => {
            setStopping(false);
          }}
        />
      ) : null}
    </>
  );
}

function LogBadge() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="hint" tabIndex={0}>
          <Lock aria-hidden="true" />
          Log
        </Badge>
      </TooltipTrigger>
      <TooltipContent>{RUNS_AS_YOU}</TooltipContent>
    </Tooltip>
  );
}

function GoesOnByItself() {
  return (
    <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
      <FastForward aria-hidden="true" className="size-3.5" />
      Goes on by itself
    </span>
  );
}

function FlowProgress({
  taskId,
  run,
  offersNextStep,
  advancing,
  onNext,
}: {
  taskId: string;
  run: FlowRun;
  offersNextStep: boolean;
  advancing: boolean;
  onNext: () => void;
}) {
  const next = upcomingStepOf(run);
  const position = <StepPosition taskId={taskId} run={run} />;
  const goesOn = run.steps[run.stepIndex]?.transition === "goes-on";
  if (run.status === "failed" || isStepCut(run) || retryOffered(run)) {
    return position;
  }
  if (run.done && run.suspension === null) {
    return <span className="shrink-0 text-muted-foreground">Done</span>;
  }
  if (run.stop !== null || run.suspension !== null) {
    return position;
  }
  if (run.next !== null && next !== undefined && run.upcoming !== null) {
    return (
      <>
        {position}
        <WithPrompt step={next}>
          <Button
            asChild
            size="sm"
            variant="outline"
            className="min-w-0 shrink"
          >
            <NextLink taskId={taskId} target={run.next}>
              <span className="truncate">
                Open step {formatCount(run.upcoming + 1)}: {stepLabel(next)}
              </span>
            </NextLink>
          </Button>
        </WithPrompt>
      </>
    );
  }
  const nextButton = (
    <Button
      size="sm"
      variant="outline"
      className="min-w-0 shrink"
      aria-disabled={advancing ? true : undefined}
      onClick={onNext}
    >
      <span className="truncate">{nextStepLabel(run)}</span>
    </Button>
  );
  return (
    <>
      {position}
      {goesOn ? <GoesOnByItself /> : null}
      {offersNextStep && nextStepOffered(run) ? (
        next === undefined ? (
          nextButton
        ) : (
          <WithPrompt step={next}>{nextButton}</WithPrompt>
        )
      ) : null}
    </>
  );
}

function StepPosition({ taskId, run }: { taskId: string; run: FlowRun }) {
  const { steps } = useStepsOfRun(run.runId);
  const shown = useTaskRuns([taskId]).find(({ runId }) => runId === run.runId);
  const lines =
    steps === null
      ? []
      : stepLines({ run: steps, scripts: [], runSteps: shown?.steps ?? [] });
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost-muted" size="xs" className="shrink-0">
          {stepCountOf(run)}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <ol aria-label="Steps of the run">
          {run.steps.map((step, index) => (
            <li key={`${String(index)}-${stepLabel(step)}`}>
              {formatCount(index + 1)}. {stepLabel(step)}:{" "}
              {lines[index]?.state ??
                stepState({ status: step.status, max: null }, step)}
            </li>
          ))}
        </ol>
      </TooltipContent>
    </Tooltip>
  );
}

function NextLink({
  taskId,
  target,
  children,
  ...props
}: {
  taskId: string;
  target: StepTarget;
  children: ReactNode;
}) {
  return (
    <Link {...props} {...stepLink(taskId, target)}>
      {children}
    </Link>
  );
}
