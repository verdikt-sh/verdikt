import type { FlowRun, FlowRunStep, StepScriptRun, Task } from "@repo/sdk";

import { useStepsOfRun, useTaskRuns } from "~/api/flow.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import { StatusGlyph } from "~/components/status-glyph";
import { WorkHere } from "~/components/work-title";
import { WorktreeFailed } from "~/components/worktree-failed";
import { useStepScriptRun } from "~/features/task-work/api/script.queries";
import { CommandQuestionBar } from "~/features/task-work/components/command-question-bar";
import { FlowStrip } from "~/features/task-work/components/flow-strip";
import { ScriptLog } from "~/features/task-work/components/script-log";
import { StepLaunch } from "~/features/task-work/components/step-launch";
import { StepLogBar } from "~/features/task-work/components/step-log-bar";
import { StepHeader } from "~/features/task-work/components/step-notice";
import { StepScriptDiff } from "~/features/task-work/components/step-script-diff";
import { WorkLine } from "~/features/task-work/components/work-switch";
import {
  stepScriptEnding,
  stepScriptWord,
} from "~/features/task-work/lib/script-end";
import { stepTitleOf } from "~/features/task-work/lib/step-title";
import { useRetryWorktree } from "~/hooks/use-retry-worktree";
import { failureAt, laneAt } from "~/lib/lanes";
import { MESSAGES } from "~/lib/messages";
import { flowRunSuffix } from "~/lib/run-title";

type ScriptStep = Extract<FlowRunStep, { kind: "script" }>;
type NeverRan = "FLOW_STEP.STOPPED" | "FLOW_STEP.NEVER_RAN";

function headOf(step: StepScriptRun, portShown: boolean): string | null {
  if (step.worktree === null) {
    return null;
  }
  const port =
    step.port === null || portShown
      ? ""
      : ` · VERDIKT_PORT=${String(step.port)}`;
  return `${step.worktree}${port}`;
}

function glyphOf(step: StepScriptRun | null): "working" | "failed" | "idle" {
  if (step?.status === "running") {
    return "working";
  }
  return step?.status === "failed" ? "failed" : "idle";
}

export function StepScriptWork({
  task,
  runId,
  seq,
  attempt,
  run,
  step,
  neverRan,
}: {
  task: Task;
  runId: string;
  seq: number;
  attempt: number | null;
  run: FlowRun;
  step: ScriptStep;
  neverRan: NeverRan;
}) {
  const { id: taskId, title: taskTitle, worktree } = task;
  const ofRun = flowRunSuffix(useTaskRuns([taskId]), runId);
  const worktreeRetry = useRetryWorktree(task);
  const { script, loading, failed } = useStepScriptRun(
    { runId, seq, attempt },
    { stepRuns: step.status === "running" },
  );
  return (
    <>
      <StepHeader taskId={taskId} taskTitle={taskTitle}>
        <WorkHere taskId={taskId}>
          {stepTitleOf(step.id, { round: run.round, ofRun })}
        </WorkHere>
        <StatusGlyph
          status={
            run.stop?.kind === "limit" && attempt === null
              ? "needs-input"
              : glyphOf(script)
          }
        />
      </StepHeader>
      <FlowStrip
        taskId={taskId}
        target={{ kind: "step", runId, seq }}
        attempt={attempt}
        offersNextStep={false}
      />
      <section aria-label="Step" className="flex min-h-0 flex-1 flex-col">
        {step.status === "running" && attempt === null ? (
          <CommandQuestionBar place={{ kind: "step", runId, seq }} />
        ) : null}
        {worktree.status === "failed" ? (
          <WorkLine>
            <WorktreeFailed failure={worktree.failure} {...worktreeRetry} />
          </WorkLine>
        ) : (
          <StepLaunch
            taskId={taskId}
            running={
              step.status === "running" &&
              attempt === null &&
              worktree.status === "ready"
            }
            starting={script?.starting === true}
          >
            <StepScriptBody
              script={script}
              loading={loading}
              failed={failed}
              missing={missingOf({ step, attempt, neverRan })}
            />
          </StepLaunch>
        )}
      </section>
    </>
  );
}

function missingOf({
  step,
  attempt,
  neverRan,
}: {
  step: ScriptStep;
  attempt: number | null;
  neverRan: NeverRan;
}): string | null {
  if (attempt !== null) {
    return MESSAGES["FLOW_STEP.LOG_NOT_KEPT"].text;
  }
  return step.status === null || step.status === "running"
    ? null
    : MESSAGES[
        step.status === "interrupted" ? "FLOW_STEP.STOPPED_BEFORE" : neverRan
      ].text;
}

function StepScriptBody({
  script,
  loading,
  failed,
  missing,
}: {
  script: StepScriptRun | null;
  loading: boolean;
  failed: boolean;
  missing: string | null;
}) {
  if (script !== null) {
    return <StepScriptArea script={script} />;
  }
  if (failed) {
    return <WorkLine>{MESSAGES["FLOW_STEP.NOT_LOADED"].text}</WorkLine>;
  }
  return loading || missing === null ? (
    <LoadingIndicator />
  ) : (
    <WorkLine>{missing}</WorkLine>
  );
}

function StepScriptArea({ script }: { script: StepScriptRun }) {
  const { steps } = useStepsOfRun(script.runId);
  const inLane = (laneAt(steps, script.seq)?.port ?? null) !== null;
  return (
    <>
      {script.ending === "changed" && script.diff !== null ? (
        <StepScriptDiff path={script.script} diff={script.diff} />
      ) : (
        <ScriptLog
          source={{
            name: `./${script.script}`,
            command: `./${script.script}`,
            log: script.log,
            head: headOf(script, inLane),
            ending: stepScriptEnding(script, failureAt(steps, script)),
            running: script.status === "running",
          }}
        />
      )}
      <StepLogBar
        ended={script.status === "running" ? null : stepScriptWord(script)}
        startedAt={script.startedAt}
        endedAt={script.endedAt}
      />
    </>
  );
}
