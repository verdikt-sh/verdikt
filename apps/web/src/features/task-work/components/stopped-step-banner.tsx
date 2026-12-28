import type { FlowRun, SkipTarget } from "@repo/sdk";
import { CircleAlert, FastForward, TriangleAlert } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useContinueStep, useSkipStep } from "~/api/flow.mutations";
import { useStepsOfRun } from "~/api/flow.queries";
import { Banner } from "~/components/ui/banner";
import { useStepMayHaveRun } from "~/features/task-work/api/script.queries";
import { useToolStepMayHaveRun } from "~/features/task-work/api/tool-step.queries";
import { useRerunAction } from "~/features/task-work/hooks/use-rerun-action";
import { useGoOnTo } from "~/hooks/use-go-on-to";
import { useLeaveOut } from "~/hooks/use-leave-out";
import { formatCount, formatNames } from "~/lib/format";
import { messageText } from "~/lib/message-text";
import { notifyFailure } from "~/lib/notify";
import { retryOffered } from "~/lib/run-control";
import { failureOf } from "~/lib/step-runs";

function skipLabel({ to, stepIndex, answers }: SkipTarget): string {
  const place = stepIndex === null ? "End the run" : to;
  return answers.length === 0 ? place : `${answers.join(", ")} → ${place}`;
}

function useSessionFailure({ runId, seq }: FlowRun, isSkill: boolean) {
  const { steps } = useStepsOfRun(runId);
  const played = steps?.steps
    .flatMap(({ stepRuns }) => stepRuns)
    .find((stepRun) => stepRun.seq === seq);
  return isSkill && played !== undefined ? failureOf(played) : null;
}

function retryText(
  run: FlowRun,
  { mayHaveActed, failure }: { mayHaveActed: boolean; failure: string | null },
): Pick<React.ComponentProps<typeof Banner>, "fit" | "note" | "detail"> {
  if (run.conflict !== null) {
    return {
      fit: "wrap",
      note: messageText("FLOW_STEP.IN_CONFLICT", { lane: run.conflict.lane }),
    };
  }
  if (run.stop?.kind === "failed") {
    return failure === null ? {} : { fit: "wrap", note: failure };
  }
  const acted = mayHaveActed
    ? messageText("FLOW_STEP.MAY_HAVE_ACTED")
    : undefined;
  if (run.reruns.length < 2) {
    return { detail: acted };
  }
  const reruns = messageText("FLOW_STEP.RETRY_RERUNS", {
    variants: formatNames(run.reruns),
  });
  return {
    fit: "wrap",
    note: acted === undefined ? reruns : `${acted} ${reruns}`,
  };
}

function SkipQuestion({
  step,
  targets,
  busy,
  onPick,
  onCancel,
}: {
  step: string;
  targets: readonly SkipTarget[];
  busy: boolean;
  onPick: (to: string) => void;
  onCancel: () => void;
}) {
  const question = useRef<HTMLDivElement>(null);
  const cancel = useEffectEvent(onCancel);
  useEffect(() => {
    const node = question.current;
    node?.querySelector("button")?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancel();
      }
    };
    node?.addEventListener("keydown", onKeyDown);
    return () => {
      node?.removeEventListener("keydown", onKeyDown);
    };
  }, []);
  return (
    <div ref={question}>
      <Banner
        tone="warning"
        fit="wrap"
        role="status"
        icon={<FastForward aria-hidden="true" />}
        title={messageText("FLOW_STEP.SKIP_TO", { step })}
        actions={[
          ...targets.map((target) => ({
            label: skipLabel(target),
            disabled: busy,
            onClick: () => {
              onPick(target.to);
            },
          })),
          { label: "Cancel", disabled: busy, onClick: onCancel },
        ]}
      />
    </div>
  );
}

export function StoppedStepBanner({
  taskId,
  run,
}: {
  taskId: string;
  run: FlowRun;
}) {
  const [asked, setAsked] = useState(false);
  const continueStep = useContinueStep();
  const rerunAction = useRerunAction(taskId, run);
  const skip = useSkipStep();
  const goTo = useGoOnTo(taskId);
  const { leaving, leaveOut } = useLeaveOut();
  const { runId, seq, conflict } = run;
  const kind = run.steps[run.stepIndex]?.kind;
  const scriptMayHaveRun = useStepMayHaveRun(run, {
    isScript: kind === "script",
  });
  const toolMayHaveRun = useToolStepMayHaveRun(
    { taskId, runId, seq },
    { isTool: kind === "tool" },
  );
  const mayHaveActed = scriptMayHaveRun || toolMayHaveRun;
  const failure = useSessionFailure(run, kind === "skill");
  const step = formatCount(run.stepIndex + 1);
  const targets = run.skipTo ?? [];
  const skipTo = (to: string | null) => {
    void skip.mutateAsync({ runId: run.runId, seq: run.seq, to }).then(
      ({ target }) => {
        setAsked(false);
        goTo(target);
      },
      (error: unknown) => {
        notifyFailure(error, "FLOW.STEP_NOT_SKIPPED");
      },
    );
  };
  const skipAction = {
    label: "Skip",
    busy: skip.isPending,
    onClick: () => {
      if (targets.length > 1) {
        setAsked(true);
        return;
      }
      skipTo(null);
    },
  };
  const continueAction = {
    label: "Continue",
    busy: continueStep.isPending,
    onClick: () => {
      void continueStep.mutateAsync({ runId: run.runId, seq: run.seq }).then(
        ({ target }) => {
          goTo(target);
        },
        (error: unknown) => {
          notifyFailure(error, "FLOW.STEP_NOT_CONTINUED");
        },
      );
    },
  };
  const leaveOutActions =
    conflict?.leavable === true
      ? [
          {
            label: `Leave ${conflict.lane} out`,
            busy: leaving,
            onClick: () => {
              leaveOut({ runId, seq: conflict.seq, lane: conflict.lane });
            },
          },
        ]
      : [];
  if (asked && conflict === null) {
    return (
      <SkipQuestion
        step={step}
        targets={targets}
        busy={skip.isPending}
        onPick={skipTo}
        onCancel={() => {
          setAsked(false);
        }}
      />
    );
  }
  if (retryOffered(run)) {
    const interrupted = run.stop?.kind !== "failed";
    return (
      <Banner
        tone="destructive"
        role="alert"
        icon={<CircleAlert aria-hidden="true" />}
        title={messageText(
          interrupted ? "FLOW_STEP.STEP_INTERRUPTED" : "FLOW_STEP.FAILED",
          { step },
        )}
        {...retryText(run, { mayHaveActed, failure })}
        actions={[
          ...(run.continues ? [continueAction] : []),
          { ...rerunAction, label: "Retry" },
          ...leaveOutActions,
          ...(run.skipTo === null || conflict !== null ? [] : [skipAction]),
        ]}
      />
    );
  }
  const needed = run.stop?.kind === "needs" ? run.stop.steps : [];
  return (
    <Banner
      tone="warning"
      role="status"
      icon={<TriangleAlert aria-hidden="true" />}
      title={messageText("FLOW_STEP.NEEDS", {
        step,
        steps: needed.join(", "),
      })}
      actions={[skipAction]}
    />
  );
}
