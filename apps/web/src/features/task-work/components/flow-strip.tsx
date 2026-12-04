import type { FlowRun } from "@repo/sdk";
import { FastForward, Workflow } from "lucide-react";

import { useNextStep } from "~/api/flow.mutations";
import { useFlowRun } from "~/api/flow.queries";
import { Button } from "~/components/ui/button";
import { notify } from "~/lib/notify";

type FlowStripProps = { sessionId: string };

export function FlowStrip({ sessionId }: FlowStripProps) {
  const run = useFlowRun(sessionId);
  const nextStep = useNextStep();
  if (run === null) {
    return null;
  }
  return (
    <section
      aria-label="Flow"
      className="flex h-9 shrink-0 items-center gap-3 border-b px-4 text-row"
    >
      <Workflow aria-hidden="true" className="size-4 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate font-mono">/{run.flowName}</span>
      <FlowProgress
        run={run}
        advancing={nextStep.isPending}
        onNext={() => {
          nextStep.mutate(
            { sessionId, fromStep: run.stepIndex },
            {
              onError: () => {
                notify("FLOW.STEP_NOT_STARTED");
              },
            },
          );
        }}
      />
    </section>
  );
}

function FlowProgress({
  run,
  advancing,
  onNext,
}: {
  run: FlowRun;
  advancing: boolean;
  onNext: () => void;
}) {
  const next = run.steps[run.stepIndex + 1];
  if (run.done || next === undefined) {
    return <span className="shrink-0 text-muted-foreground">Done</span>;
  }
  const goesOn = run.steps[run.stepIndex]?.transition === "goes-on";
  return (
    <>
      <span className="shrink-0 text-muted-foreground">
        Step {run.stepIndex + 1} of {run.steps.length}
      </span>
      {goesOn ? (
        <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
          <FastForward aria-hidden="true" className="size-3.5" />
          Goes on by itself
        </span>
      ) : null}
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
        Next step: /{next.skill}
      </Button>
    </>
  );
}
