import type { FlowRun, FlowRunStep, StepTarget } from "@repo/sdk";
import { Link, useNavigate } from "@tanstack/react-router";
import { FastForward, Lock, Workflow } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import { useNextStep } from "~/api/flow.mutations";
import { useFlowRunAt } from "~/api/flow.queries";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { HeldStepBanner } from "~/features/task-work/components/held-step-banner";
import { stepLink } from "~/features/task-work/lib/step-link";
import { formatCount } from "~/lib/format";
import { notifyFailure } from "~/lib/notify";

const ARGS_SHOWN = 40;

type FlowStripProps = {
  taskId: string;
  target: StepTarget;
  offersNextStep: boolean;
};

const RUNS_AS_YOU = "Runs as you, with the network. Trust is its permission.";

const STATUS_LABELS = {
  running: "running",
  waiting: "waiting",
  success: "success",
  failed: "failed",
  canceled: "canceled",
  interrupted: "interrupted",
  suspended: "suspended",
  skipped: "skipped",
} as const satisfies Record<NonNullable<FlowRunStep["status"]>, string>;

function argsShown(args: string): string {
  const shown = args.replaceAll("$ARGUMENTS", "…");
  return shown.length > ARGS_SHOWN
    ? `${shown.slice(0, ARGS_SHOWN - 1).trimEnd()}…`
    : shown;
}

function stepLabel(step: FlowRunStep): string {
  if (step.kind === "script") {
    return `./${step.path}`;
  }
  return step.args === null
    ? `/${step.skill}`
    : `/${step.skill} ${argsShown(step.args)}`;
}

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
      <TooltipContent>{step.prompt}</TooltipContent>
    </Tooltip>
  );
}

export function FlowStrip({ taskId, target, offersNextStep }: FlowStripProps) {
  const run = useFlowRunAt(target);
  const nextStep = useNextStep();
  useFollowsTheNextStep({
    taskId,
    here: targetKey(target) ?? "",
    next: run === null ? undefined : run.next,
  });
  if (run === null) {
    return null;
  }
  const current = run.steps[run.stepIndex];
  return (
    <>
      <section
        aria-label="Flow"
        className="flex h-header-row shrink-0 items-center gap-3 border-b px-4 text-row"
      >
        <Workflow aria-hidden="true" className="size-4 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono">
          /{run.flowName}
        </span>
        {current?.kind === "script" ? <LogBadge /> : null}
        <FlowProgress
          taskId={taskId}
          run={run}
          offersNextStep={
            offersNextStep &&
            target.kind === "session" &&
            run.missing.length === 0
          }
          advancing={nextStep.isPending}
          onNext={() => {
            if (target.kind !== "session") {
              return;
            }
            nextStep.mutate(
              { sessionId: target.sessionId, fromStep: run.seq },
              {
                onError: () => {
                  notifyFailure(null, "FLOW.STEP_NOT_STARTED");
                },
              },
            );
          }}
        />
      </section>
      <HeldStepBanner taskId={taskId} run={run} />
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
  const next = run.upcoming === null ? undefined : run.steps[run.upcoming];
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
  if (run.done) {
    return <span className="shrink-0 text-muted-foreground">Done</span>;
  }
  if (run.stop !== null) {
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
      onClick={() => {
        if (!advancing) {
          onNext();
        }
      }}
    >
      {next === undefined ? "Next step" : `Next step: ${stepLabel(next)}`}
    </Button>
  );
  return (
    <>
      {position}
      {goesOn ? <GoesOnByItself /> : null}
      {offersNextStep ? (
        next === undefined ? (
          nextButton
        ) : (
          <WithPrompt step={next}>{nextButton}</WithPrompt>
        )
      ) : null}
    </>
  );
}

function roundLabel(round: number): string {
  return round > 0 ? `, round ${formatCount(round + 1)}` : "";
}

function statusOf(step: FlowRunStep): string {
  return step.status === null
    ? "not run yet"
    : `${STATUS_LABELS[step.status]}${roundLabel(step.round)}`;
}

function StepPosition({ run }: { run: FlowRun }) {
  const { round } = run;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost-muted" size="xs" className="shrink-0">
          Step {formatCount(run.stepIndex + 1)} of{" "}
          {formatCount(run.steps.length)}
          {roundLabel(round)}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <ol aria-label="Steps of the run">
          {run.steps.map((step, index) => (
            <li key={`${String(index)}-${stepLabel(step)}`}>
              {formatCount(index + 1)}. {stepLabel(step)}: {statusOf(step)}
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
