import type { FlowRun } from "@repo/sdk";

import { formatCount } from "~/lib/format";
import { stepName } from "~/lib/run-control";
import { type PhaseShown, phasePlace } from "~/lib/workflow-status";

function currentLabel(run: FlowRun): string {
  const step = run.steps[run.stepIndex];
  return step === undefined ? "" : stepName(step);
}

function PhaseHeading({ run, phase }: { run: FlowRun; phase: PhaseShown }) {
  return (
    <>
      <span className="min-w-0 truncate font-mono">
        /{run.parent?.flowName ?? run.flowName}
        <span className="text-muted-foreground">
          {run.parent === null ? null : ` › ${run.parent.stepId}`}
          {` › ${currentLabel(run)} › `}
          <span className="text-foreground">{phase.title}</span>
        </span>
      </span>
      <span className="shrink-0 text-note-muted">
        phase {phasePlace(phase)}
      </span>
    </>
  );
}

export function SubStepHeading({
  run,
  phase,
}: {
  run: FlowRun;
  phase?: PhaseShown | undefined;
}) {
  if (phase !== undefined) {
    return <PhaseHeading run={run} phase={phase} />;
  }
  if (run.parent === null) {
    return <span className="min-w-0 truncate font-mono">/{run.flowName}</span>;
  }
  return (
    <span className="min-w-0 truncate font-mono">
      /{run.parent.flowName}
      <span className="text-muted-foreground">
        {" › "}
        {run.parent.stepId}
        {" › "}
        {currentLabel(run)}
      </span>
    </span>
  );
}

export function stepCountOf(run: FlowRun): string {
  const own = `${formatCount(run.stepIndex + 1)} of ${formatCount(run.steps.length)}`;
  if (run.parent === null) {
    return `Step ${own}`;
  }
  const { stepIndex, stepCount } = run.parent;
  return `Step ${formatCount(stepIndex + 1)} of ${formatCount(stepCount)} · sub-step ${own}`;
}
