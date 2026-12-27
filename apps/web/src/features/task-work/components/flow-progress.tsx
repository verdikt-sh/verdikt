import type { FlowRun, FlowRunStep, StepTarget } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { FastForward } from "lucide-react";
import type { ReactNode } from "react";

import { useStepsOfRun, useTaskRuns } from "~/api/flow.queries";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { ShownWithRoom } from "~/features/task-work/components/shown-with-room";
import { stepCountOf } from "~/features/task-work/components/sub-step-heading";
import {
  nextStepLabel,
  nextStepOffered,
  stepLabel,
  upcomingStepOf,
} from "~/lib/flow-entries";
import { formatCount } from "~/lib/format";
import { isStepCut, retryOffered } from "~/lib/run-control";
import { statusLook } from "~/lib/run-status";
import { stepLink } from "~/lib/step-link";
import { stepLines, stepState } from "~/lib/step-runs";

const GOES_ON = "Goes on by itself";

function WithPrompt({
  step,
  children,
}: {
  step: FlowRunStep;
  children: ReactNode;
}) {
  if (
    step.kind === "script" ||
    step.kind === "tool" ||
    step.kind === "merge" ||
    step.kind === "flow"
  ) {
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

function GoesOnByItself() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
          <FastForward aria-hidden="true" className="size-3.5" />
          <span className="sr-only @xl:not-sr-only">{GOES_ON}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{GOES_ON}</TooltipContent>
    </Tooltip>
  );
}

function RunOver({ status }: { status: "canceled" | "success" }) {
  return (
    <span className="shrink-0 text-muted-foreground">
      {statusLook(status).label}
    </span>
  );
}

function playsByItself(run: FlowRun): boolean {
  const current = run.steps[run.stepIndex];
  return current?.transition === "goes-on" && current.status === "running";
}

export function FlowProgress({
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
  const position = <RunPlace taskId={taskId} run={run} />;
  const goesOn = playsByItself(run) && !run.paused;
  if (run.status === "failed" || isStepCut(run) || retryOffered(run)) {
    return position;
  }
  if (run.status === "canceled" && run.next === null) {
    return position;
  }
  if (run.done && run.status === "success") {
    return <RunOver status="success" />;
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

function RunPlace({ taskId, run }: { taskId: string; run: FlowRun }) {
  return run.status === "canceled" ? (
    <RunOver status="canceled" />
  ) : (
    <StepPosition taskId={taskId} run={run} />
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
    <ShownWithRoom className="shrink-99999999">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost-muted" size="xs">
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
    </ShownWithRoom>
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
