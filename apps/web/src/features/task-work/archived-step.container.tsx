import type { StepScriptRun } from "@repo/sdk";
import { useParams, useSearch } from "@tanstack/react-router";

import { useStepsOfRun } from "~/api/flow.queries";
import { ArchivedHeader } from "~/components/app-shell/archived-header";
import {
  ArchivedNote,
  taskItemOf,
  WithArchivedTask,
} from "~/components/app-shell/archived-page-state";
import { LoadingIndicator } from "~/components/loading-indicator";
import { useStepScriptRun } from "~/features/task-work/api/script.queries";
import { ScriptLog } from "~/features/task-work/components/script-log";
import { StepLogBar } from "~/features/task-work/components/step-log-bar";
import { StepScriptDiff } from "~/features/task-work/components/step-script-diff";
import { stepScriptEnding } from "~/features/task-work/lib/script-end";
import { messageText } from "~/lib/message-text";
import { MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

const FROM = "/_app/archived/tasks/$archivedTaskId/runs/$runId/steps/$seq";

function ScriptOutput({ script }: { script: StepScriptRun }) {
  const command = `./${script.script}`;
  return (
    <>
      {script.diff === null ? (
        <ScriptLog
          source={{
            name: command,
            command,
            log: script.log,
            head: null,
            ending: stepScriptEnding(script),
            running: false,
          }}
        />
      ) : (
        <StepScriptDiff path={script.script} diff={script.diff} />
      )}
      <StepLogBar step={script} />
    </>
  );
}

function StepOutput({
  runId,
  seq,
  attempt,
}: {
  runId: string;
  seq: number;
  attempt: number | null;
}) {
  const { script, loading, failed } = useStepScriptRun(
    { runId, seq, attempt },
    { stepRuns: false },
  );
  if (failed) {
    return <ArchivedNote text={MESSAGES["FLOW_STEP.NOT_LOADED"].text} />;
  }
  if (loading) return <LoadingIndicator />;
  return script === null ? (
    <ArchivedNote
      text={messageText("ARCHIVED.STEP_NOT_HERE", {
        device: THIS_DEVICE.device,
      })}
    />
  ) : (
    <ScriptOutput script={script} />
  );
}

export function ArchivedStepContainer() {
  const { archivedTaskId, runId, seq: shownSeq } = useParams({ from: FROM });
  const attempt = useSearch({
    from: FROM,
    select: (search) => search.attempt ?? null,
  });
  const seq = Number(shownSeq);
  const { steps } = useStepsOfRun(runId);
  const step = steps?.steps.find(({ stepRuns }) =>
    stepRuns.some((stepRun) => stepRun.seq === seq),
  );
  return (
    <WithArchivedTask taskId={archivedTaskId}>
      {(task) => (
        <main
          aria-label="Archived step"
          className="flex min-h-0 flex-1 flex-col"
        >
          <ArchivedHeader
            item={taskItemOf(task)}
            within={task}
            title={step?.id ?? "Step"}
            mono
          />
          <StepOutput runId={runId} seq={seq} attempt={attempt} />
        </main>
      )}
    </WithArchivedTask>
  );
}
