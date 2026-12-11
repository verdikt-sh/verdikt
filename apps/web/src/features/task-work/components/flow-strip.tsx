import type { FlowRun, FlowRunStep } from "@repo/sdk";
import { Link, useNavigate } from "@tanstack/react-router";
import { FastForward, Workflow } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import { useNextStep } from "~/api/flow.mutations";
import { useFlowRun } from "~/api/flow.queries";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { notifyFailure } from "~/lib/notify";

const ARGS_SHOWN = 40;

type FlowStripProps = {
  taskId: string;
  sessionId: string;
  offersNextStep: boolean;
};

function argsShown(args: string): string {
  const shown = args.replaceAll("$ARGUMENTS", "…");
  return shown.length > ARGS_SHOWN
    ? `${shown.slice(0, ARGS_SHOWN - 1).trimEnd()}…`
    : shown;
}

function stepLabel({ skill, args }: FlowRunStep): string {
  return args === null ? `/${skill}` : `/${skill} ${argsShown(args)}`;
}

function WithPrompt({
  step,
  children,
}: {
  step: FlowRunStep;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{step.prompt}</TooltipContent>
    </Tooltip>
  );
}

export function FlowStrip({
  taskId,
  sessionId,
  offersNextStep,
}: FlowStripProps) {
  const run = useFlowRun(sessionId);
  const nextStep = useNextStep();
  useFollowsTheNextStep({
    taskId,
    sessionId,
    nextSessionId: run === null ? undefined : run.nextSessionId,
  });
  if (run === null) {
    return null;
  }
  return (
    <section
      aria-label="Flow"
      className="flex h-header-row shrink-0 items-center gap-3 border-b px-4 text-row"
    >
      <Workflow aria-hidden="true" className="size-4 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate font-mono">/{run.flowName}</span>
      <FlowProgress
        taskId={taskId}
        run={run}
        offersNextStep={offersNextStep}
        advancing={nextStep.isPending}
        onNext={() => {
          nextStep.mutate(
            { sessionId, fromStep: run.stepIndex },
            {
              onError: () => {
                notifyFailure(null, "FLOW.STEP_NOT_STARTED");
              },
            },
          );
        }}
      />
    </section>
  );
}

function useFollowsTheNextStep({
  taskId,
  sessionId,
  nextSessionId,
}: {
  taskId: string;
  sessionId: string;
  nextSessionId: string | null | undefined;
}): void {
  const navigate = useNavigate();
  const seen = useRef({ sessionId, nextSessionId });
  useEffect(() => {
    const before = seen.current;
    seen.current = { sessionId, nextSessionId };
    if (
      before.sessionId === sessionId &&
      before.nextSessionId === null &&
      typeof nextSessionId === "string"
    ) {
      void navigate({
        to: "/tasks/$taskId/sessions/$sessionId",
        params: { taskId, sessionId: nextSessionId },
      });
    }
  }, [navigate, taskId, sessionId, nextSessionId]);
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
  const next = run.steps[run.stepIndex + 1];
  if (run.done || next === undefined) {
    return <span className="shrink-0 text-muted-foreground">Done</span>;
  }
  const position = (
    <span className="shrink-0 text-muted-foreground">
      Step {run.stepIndex + 1} of {run.steps.length}
    </span>
  );
  if (run.nextSessionId !== null) {
    return (
      <>
        {position}
        <WithPrompt step={next}>
          <Button asChild size="sm" variant="outline">
            <Link
              to="/tasks/$taskId/sessions/$sessionId"
              params={{ taskId, sessionId: run.nextSessionId }}
            >
              Open step {run.stepIndex + 2}: {stepLabel(next)}
            </Link>
          </Button>
        </WithPrompt>
      </>
    );
  }
  const goesOn = run.steps[run.stepIndex]?.transition === "goes-on";
  return (
    <>
      {position}
      {goesOn ? (
        <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
          <FastForward aria-hidden="true" className="size-3.5" />
          Goes on by itself
        </span>
      ) : null}
      {offersNextStep ? (
        <WithPrompt step={next}>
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
            Next step: {stepLabel(next)}
          </Button>
        </WithPrompt>
      ) : null}
    </>
  );
}
