import type { FlowRun, StepTarget } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";
import { CircleAlert, Pause, TriangleAlert } from "lucide-react";
import { useState } from "react";

import {
  useEnterOutput,
  useOneMoreRound,
  useRerunStep,
  useSkipStep,
} from "~/api/flow.mutations";
import { Banner, bannerVariants } from "~/components/ui/banner";
import { Button } from "~/components/ui/button";
import { InlineCode } from "~/components/ui/inline-code";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { useResumeFlow } from "~/hooks/use-resume-flow";
import { formatCount } from "~/lib/format";
import { messageText } from "~/lib/message-text";
import { notifyFailure } from "~/lib/notify";
import { retryOffered, skipOffered } from "~/lib/run-control";
import { stepLink } from "~/lib/step-link";

export function HeldStepBanner({
  taskId,
  run,
}: {
  taskId: string;
  run: FlowRun;
}) {
  const [entering, setEntering] = useState(false);
  const rerun = useRerunStep();
  const skip = useSkipStep();
  const oneMoreRound = useOneMoreRound();
  const navigate = useNavigate();
  const [key] = run.missing;
  const goTo = (target: StepTarget | null) => {
    if (target !== null) {
      void navigate(stepLink(taskId, target));
    }
  };
  const rerunAction = {
    label: "Rerun the step",
    busy: rerun.isPending,
    onClick: () => {
      void rerun.mutateAsync({ runId: run.runId, seq: run.seq }).then(
        ({ target }) => {
          goTo(target);
        },
        (error: unknown) => {
          notifyFailure(error, "FLOW.STEP_NOT_RERUN");
        },
      );
    },
  };
  const step = formatCount(run.stepIndex + 1);
  const skipAction = {
    label: "Skip",
    busy: skip.isPending,
    onClick: () => {
      void skip.mutateAsync({ runId: run.runId, seq: run.seq }).then(
        ({ target }) => {
          goTo(target);
        },
        (error: unknown) => {
          notifyFailure(error, "FLOW.STEP_NOT_SKIPPED");
        },
      );
    },
  };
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
        detail={
          interrupted && run.steps[run.stepIndex]?.kind === "script"
            ? messageText("FLOW_STEP.MAY_HAVE_ACTED")
            : undefined
        }
        actions={[{ ...rerunAction, label: "Retry" }, skipAction]}
      />
    );
  }
  if (run.stop?.kind === "needs" && skipOffered(run)) {
    return (
      <Banner
        tone="warning"
        role="status"
        icon={<TriangleAlert aria-hidden="true" />}
        title={messageText("FLOW_STEP.NEEDS", {
          step,
          steps: run.stop.steps.join(", "),
        })}
        actions={[skipAction]}
      />
    );
  }
  if (run.paused) {
    return <PausedBanner taskId={taskId} run={run} />;
  }
  if (run.stop?.kind === "limit") {
    const { max, target } = run.stop;
    return (
      <Banner
        tone="warning"
        role="status"
        icon={<TriangleAlert aria-hidden="true" />}
        title={
          max === 1
            ? messageText("FLOW_STEP.LIMIT_ONCE", { target })
            : messageText("FLOW_STEP.LIMIT", { target, max: formatCount(max) })
        }
        actions={[
          {
            label: "One more round",
            busy: oneMoreRound.isPending,
            onClick: () => {
              void oneMoreRound
                .mutateAsync({ runId: run.runId, seq: run.seq })
                .then(
                  ({ target: started }) => {
                    goTo(started);
                  },
                  (error: unknown) => {
                    notifyFailure(error, "FLOW.ROUND_NOT_STARTED");
                  },
                );
            },
          },
        ]}
      />
    );
  }
  if (run.stop?.kind === "answer") {
    return (
      <Banner
        tone="warning"
        role="status"
        icon={<TriangleAlert aria-hidden="true" />}
        title={
          run.stop.answer === null
            ? messageText("FLOW_STEP.NO_ANSWER", { step })
            : messageText("FLOW_STEP.UNLISTED_ANSWER", {
                step,
                answer: run.stop.answer,
              })
        }
        actions={[rerunAction]}
      />
    );
  }
  if (key === undefined) {
    return null;
  }
  if (entering) {
    return (
      <ValueEntry
        runId={run.runId}
        seq={run.seq}
        outputKey={key}
        onClose={() => {
          setEntering(false);
        }}
      />
    );
  }
  return (
    <Banner
      tone="warning"
      role="status"
      icon={<TriangleAlert aria-hidden="true" />}
      title={`${run.missing.join(", ")} missing`}
      actions={[
        rerunAction,
        {
          label: "Enter the value",
          onClick: () => {
            setEntering(true);
          },
        },
      ]}
    />
  );
}

function PausedBanner({ taskId, run }: { taskId: string; run: FlowRun }) {
  const resumeFlow = useResumeFlow(taskId);
  return (
    <Banner
      tone="muted"
      role="status"
      icon={<Pause aria-hidden="true" />}
      title={messageText(
        run.stop?.kind === "paused" ? "FLOW_STEP.PAUSED" : "FLOW_STEP.PAUSING",
      )}
      actions={[
        {
          label: "Resume",
          busy: resumeFlow.resuming,
          onClick: () => {
            resumeFlow.resume(run.runId);
          },
        },
      ]}
    />
  );
}

function ValueEntry({
  runId,
  seq,
  outputKey,
  onClose,
}: {
  runId: string;
  seq: number;
  outputKey: string;
  onClose: () => void;
}) {
  const [value, setValue] = useState("");
  const enter = useEnterOutput();
  return (
    <form
      aria-label={`Enter ${outputKey}`}
      className={bannerVariants({ tone: "warning", edge: "top", fit: "line" })}
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim() === "" || enter.isPending) {
          return;
        }
        enter.mutate(
          { runId, seq, key: outputKey, value: value.trim() },
          {
            onSuccess: ({ handled }) => {
              if (!handled) {
                notifyFailure(null, "FLOW.VALUE_NOT_ENTERED");
                return;
              }
              setValue("");
              onClose();
            },
            onError: (error) => {
              notifyFailure(error, "FLOW.VALUE_NOT_ENTERED");
            },
          },
        );
      }}
    >
      <Label htmlFor="held-step-value">
        <InlineCode>{outputKey}</InlineCode>
      </Label>
      <Input
        id="held-step-value"
        variant="code"
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            onClose();
          }
        }}
      />
      <Button size="xs" type="submit" disabled={value.trim() === ""}>
        Save
      </Button>
      <Button size="xs" variant="ghost" type="button" onClick={onClose}>
        Cancel
      </Button>
    </form>
  );
}
