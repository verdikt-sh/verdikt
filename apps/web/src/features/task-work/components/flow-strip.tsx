import type { FlowRun, FlowRunStep, StepTarget } from "@repo/sdk";
import { Link, useNavigate } from "@tanstack/react-router";
import { Ellipsis, FastForward, Lock, Workflow } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import { useFlowRunAt, useStepsOfRun } from "~/api/flow.queries";
import { FlowEntryItems } from "~/components/flow-entry-items";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { HeldStepBanner } from "~/features/task-work/components/held-step-banner";
import { RoundsMenu } from "~/features/task-work/components/rounds-menu";
import { SuspendedStepBanner } from "~/features/task-work/components/suspended-step-banner";
import { useAdvanceFlow } from "~/hooks/use-advance-flow";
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
import { formatCount } from "~/lib/format";
import { stepLink } from "~/lib/step-link";
import { stepState } from "~/lib/step-runs";
import { graphLink } from "~/lib/task-view-search";

type FlowStripProps = {
  taskId: string;
  target: StepTarget;
  offersNextStep: boolean;
};

const RUNS_AS_YOU = "Runs as you, with the network. Trust is its permission.";

function targetKey(target: StepTarget | null | undefined): string | null {
  if (target === null || target === undefined) {
    return null;
  }
  return target.kind === "session"
    ? `session:${target.sessionId}`
    : `step:${target.runId}/${String(target.seq)}`;
}

function WithPrompt({
  step,
  children,
}: {
  step: FlowRunStep;
  children: ReactNode;
}) {
  if (step.kind === "script") {
    return children;
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>
        {step.kind === "ask" ? step.question : step.prompt}
      </TooltipContent>
    </Tooltip>
  );
}

export function FlowStrip({ taskId, target, offersNextStep }: FlowStripProps) {
  const { run, next } = useFlowRunAt(target);
  const { advancing, advance } = useAdvanceFlow();
  const navigate = useNavigate();
  useFollowsTheNextStep({ taskId, here: targetKey(target) ?? "", next });
  const canAdvance = offersNextStep && target.kind === "session";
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
      <SuspendedStepBanner taskId={taskId} run={run} />
      <section
        aria-label="Flow"
        className="flex h-header-row shrink-0 items-center gap-3 border-b px-4 text-row"
      >
        <Workflow aria-hidden="true" className="size-4 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono">
          /{run.flowName}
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
          entries={entries}
          onEntry={(id) => {
            if (id === "next-step") onNext();
          }}
        />
      </section>
      <HeldStepBanner taskId={taskId} run={run} />
    </>
  );
}

function FlowRunMenu({
  entries,
  onEntry,
}: {
  entries: readonly FlowEntry[];
  onEntry: (id: FlowEntryId) => void;
}) {
  return (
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
      </DropdownMenuContent>
    </DropdownMenu>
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

function useFollowsTheNextStep({
  taskId,
  here,
  next,
}: {
  taskId: string;
  here: string;
  next: StepTarget | null | undefined;
}): void {
  const navigate = useNavigate();
  const seen = useRef({ here, next });
  useEffect(() => {
    const before = seen.current;
    if (before.here === here && next === undefined) {
      return;
    }
    seen.current = { here, next };
    if (
      before.here !== here ||
      before.next !== null ||
      next === null ||
      next === undefined
    ) {
      return;
    }
    void navigate(stepLink(taskId, next));
  }, [navigate, taskId, here, next]);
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
  const position = <StepPosition run={run} />;
  const goesOn = run.steps[run.stepIndex]?.transition === "goes-on";
  if (run.status === "failed") {
    return (
      <>
        {position}
        {goesOn ? <GoesOnByItself /> : null}
      </>
    );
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
          <Button asChild size="sm" variant="outline">
            <NextLink taskId={taskId} target={run.next}>
              Open step {formatCount(run.upcoming + 1)}: {stepLabel(next)}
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
      aria-disabled={advancing ? true : undefined}
      onClick={onNext}
    >
      {nextStepLabel(run)}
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

function StepPosition({ run }: { run: FlowRun }) {
  const { steps } = useStepsOfRun(run.runId);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost-muted" size="xs" className="shrink-0">
          Step {formatCount(run.stepIndex + 1)} of{" "}
          {formatCount(run.steps.length)}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <ol aria-label="Steps of the run">
          {run.steps.map((step, index) => (
            <li key={`${String(index)}-${stepLabel(step)}`}>
              {formatCount(index + 1)}. {stepLabel(step)}:{" "}
              {stepState(
                { status: step.status, max: steps?.steps[index]?.max ?? null },
                step,
              )}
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
