import type { FlowRun } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";

import { useEnterOutput, useRerunStep } from "~/api/flow.mutations";
import { Banner, bannerVariants } from "~/components/ui/banner";
import { Button } from "~/components/ui/button";
import { InlineCode } from "~/components/ui/inline-code";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { notifyFailure } from "~/lib/notify";

export function HeldStepBanner({
  taskId,
  run,
}: {
  taskId: string;
  run: FlowRun;
}) {
  const [entering, setEntering] = useState(false);
  const rerun = useRerunStep();
  const navigate = useNavigate();
  const [key] = run.missing;
  if (key === undefined) {
    return null;
  }
  if (entering) {
    return (
      <ValueEntry
        runId={run.runId}
        seq={run.stepIndex}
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
        {
          label: "Rerun the step",
          busy: rerun.isPending,
          onClick: () => {
            void rerun
              .mutateAsync({ runId: run.runId, seq: run.stepIndex })
              .then(
                ({ target }) => {
                  if (target?.kind === "session") {
                    void navigate({
                      to: "/tasks/$taskId/sessions/$sessionId",
                      params: { taskId, sessionId: target.sessionId },
                    });
                  }
                },
                (error: unknown) => {
                  notifyFailure(error, "FLOW.STEP_NOT_RERUN");
                },
              );
          },
        },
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
