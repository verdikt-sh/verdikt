import type { StepTarget, SubFlowRun } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { Pause, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { useRunResuming } from "~/api/flow.mutations";
import { useTaskRuns } from "~/api/flow.queries";
import { Banner } from "~/components/ui/banner";
import { useResumeFlow } from "~/hooks/use-resume-flow";
import { messageText } from "~/lib/message-text";
import { waitingSubFlowOf } from "~/lib/run-look";
import { stepToOpen } from "~/lib/run-summary";
import { stepLink } from "~/lib/step-link";

export function WaitingSubFlowBanner({
  taskId,
  runId,
}: {
  taskId: string;
  runId: string;
}) {
  const runs = useTaskRuns([taskId]);
  const run = runs.find((candidate) => candidate.runId === runId);
  const waiting = run === undefined ? null : waitingSubFlowOf(run.steps);
  if (waiting === null || waiting.kind === "waiting") return null;
  return waiting.kind === "decision" ? (
    <DecidingSubFlow taskId={taskId} sub={waiting.sub} />
  ) : (
    <PausedSubFlow taskId={taskId} sub={waiting.sub} kind={waiting.kind} />
  );
}

function PausedSubFlow({
  taskId,
  sub,
  kind,
}: {
  taskId: string;
  sub: SubFlowRun;
  kind: "paused" | "pausing";
}) {
  const resumeFlow = useResumeFlow(taskId);
  const resuming = useRunResuming(sub.runId);
  return (
    <Banner
      tone="muted"
      role="status"
      icon={<Pause aria-hidden="true" />}
      title={messageText(
        kind === "pausing"
          ? "FLOW_STEP.SUB_FLOW_PAUSING"
          : "FLOW_STEP.SUB_FLOW_PAUSED",
        { flow: sub.flowName },
      )}
      actions={[
        {
          label: "Resume",
          busy: resuming,
          onClick: () => {
            resumeFlow.resume(sub.runId);
          },
        },
      ]}
    />
  );
}

function linkTo(taskId: string, target: StepTarget) {
  return (label: ReactNode) => (
    <Link {...stepLink(taskId, target)}>{label}</Link>
  );
}

function DecidingSubFlow({ taskId, sub }: { taskId: string; sub: SubFlowRun }) {
  const step = stepToOpen(sub);
  return (
    <Banner
      tone="warning"
      role="status"
      icon={<TriangleAlert aria-hidden="true" />}
      title={messageText("FLOW_STEP.SUB_FLOW_DECIDES", { flow: sub.flowName })}
      actions={
        step === null
          ? []
          : [
              {
                label: "Open sub-step",
                link: linkTo(taskId, step.target),
              },
            ]
      }
    />
  );
}
