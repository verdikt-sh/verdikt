import type { FlowRun, FlowRunStep, StepScriptRun, Task } from "@repo/sdk";
import { Navigate, useParams, useSearch } from "@tanstack/react-router";
import type { ReactNode } from "react";

import {
  useFlowRunStep,
  useStepsOfRun,
  useSubFlowOf,
  useTaskRuns,
} from "~/api/flow.queries";
import { useTaskList } from "~/api/task.queries";
import { NotFound } from "~/components/app-shell/not-found";
import { LoadingIndicator } from "~/components/loading-indicator";
import { StatusGlyph } from "~/components/status-glyph";
import { WorkHere } from "~/components/work-title";
import { WorktreeFailed } from "~/components/worktree-failed";
import { useStepScriptRun } from "~/features/task-work/api/script.queries";
import { AnsweredStage } from "~/features/task-work/components/answered-stage";
import { CommandQuestionBar } from "~/features/task-work/components/command-question-bar";
import { DecisionStage } from "~/features/task-work/components/decision-stage";
import { FlowStrip } from "~/features/task-work/components/flow-strip";
import { JoinBlock } from "~/features/task-work/components/join-block";
import { MergeHeldBanner } from "~/features/task-work/components/merge-held-banner";
import { OnceWorktreeBack } from "~/features/task-work/components/once-worktree-back";
import { ScriptLog } from "~/features/task-work/components/script-log";
import { StepLaunch } from "~/features/task-work/components/step-launch";
import { StepLogBar } from "~/features/task-work/components/step-log-bar";
import {
  StepHeader,
  StepNotice,
} from "~/features/task-work/components/step-notice";
import { StepScriptDiff } from "~/features/task-work/components/step-script-diff";
import { VariantLeft } from "~/features/task-work/components/variant-left";
import { WorkLine } from "~/features/task-work/components/work-switch";
import { stepScriptEnding } from "~/features/task-work/lib/script-end";
import { useRetryWorktree } from "~/hooks/use-retry-worktree";
import { formatCount } from "~/lib/format";
import { itemPlayedAt } from "~/lib/item-runs";
import { failureAt, laneAt } from "~/lib/lanes";
import { type LeftVariant, leftVariantAt } from "~/lib/left-variants";
import { MESSAGES } from "~/lib/messages";
import { statusLook } from "~/lib/run-status";
import { flowRunSuffix } from "~/lib/run-title";
import { stepLink } from "~/lib/step-link";
import { mergeAt, variantPartAt } from "~/lib/step-runs";

type ScriptStep = Extract<FlowRunStep, { kind: "script" }>;
type NeverRan = "FLOW_STEP.STOPPED" | "FLOW_STEP.NEVER_RAN";
type SubFlowStep = Extract<FlowRunStep, { kind: "flow" }>;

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

function titleOf(
  { id }: ScriptStep,
  { round, ofRun }: { round: number; ofRun: string | null },
): string {
  return [id, round > 0 ? `round ${formatCount(round + 1)}` : null, ofRun]
    .filter((part) => part !== null)
    .join(" · ");
}

function glyphOf(step: StepScriptRun | null): "working" | "failed" | "idle" {
  if (step?.status === "running") {
    return "working";
  }
  return step?.status === "failed" ? "failed" : "idle";
}

export function StepWorkContainer() {
  const params = useParams({
    from: "/_app/tasks/$taskId/runs/$runId/steps/$seq",
  });
  const seq = Number(params.seq);
  const attempt = useSearch({
    from: "/_app/tasks/$taskId/runs/$runId/steps/$seq",
    select: (search) => search.attempt ?? null,
  });
  const taskList = useTaskList();
  const read = useFlowRunStep({ runId: params.runId, seq });
  const runs = useTaskRuns([params.taskId]);
  const left = leftVariantAt(runs, {
    kind: "step",
    runId: params.runId,
    seq,
  });
  const landing =
    variantPartAt(runs, { kind: "step", runId: params.runId, seq }) ===
    "parent";
  if (read.failed) {
    return <WorkLine>{MESSAGES["FLOW_STEP.NOT_LOADED"].text}</WorkLine>;
  }
  if (taskList.data === undefined || read.loading) {
    return taskList.isError ? (
      <WorkLine>{MESSAGES["TASKS.NOT_LOADED"].text}</WorkLine>
    ) : (
      <LoadingIndicator />
    );
  }
  const task = taskList.data.tasks.find(
    (candidate) => candidate.id === params.taskId,
  );
  if (task !== undefined && landing) {
    return (
      <>
        <FlowStrip
          taskId={task.id}
          target={{ kind: "step", runId: params.runId, seq }}
          offersNextStep={false}
        />
        <LoadingIndicator />
      </>
    );
  }
  const run = read.step?.run;
  const step = run?.steps[run.stepIndex];
  const item = itemPlayedAt(runs, { runId: params.runId, seq });
  if (item !== null) {
    return <Navigate {...stepLink(params.taskId, item)} replace />;
  }
  if (task !== undefined && left?.isStep === true && step?.kind !== "flow") {
    return <VariantStepLeft task={task} left={left} />;
  }
  if (task === undefined || run === undefined || step === undefined) {
    return <NotFound />;
  }
  const neverAnswered = step.status === "canceled" && run.answer === null;
  if (asksIn(run, step)) {
    return (
      <StepNotice
        taskId={task.id}
        taskTitle={task.title}
        runId={params.runId}
        seq={seq}
        step={step}
        message={askedMessageOf(run, neverAnswered)}
        body={bodyOf(task, { run, step })}
      />
    );
  }
  return (
    <RunStepWork
      task={task}
      runId={params.runId}
      seq={seq}
      attempt={attempt}
      run={run}
      step={step}
      merge={mergeAt(runs, { runId: params.runId, seq })}
      neverAnswered={neverAnswered}
    />
  );
}

function RunStepWork({
  task,
  runId,
  seq,
  attempt,
  run,
  step,
  merge,
  neverAnswered,
}: {
  task: Task;
  runId: string;
  seq: number;
  attempt: number | null;
  run: FlowRun;
  step: FlowRunStep;
  merge: ReturnType<typeof mergeAt>;
  neverAnswered: boolean;
}) {
  if (step.kind === "flow") {
    return (
      <FlowStepWork
        taskId={task.id}
        taskTitle={task.title}
        runId={runId}
        seq={seq}
        step={step}
      />
    );
  }
  if (step.kind === "merge" && merge !== null) {
    return (
      <>
        <StepHeader taskId={task.id} taskTitle={task.title}>
          <WorkHere taskId={task.id}>{step.id}</WorkHere>
          <StatusGlyph status={statusLook(step.status).glyph} />
        </StepHeader>
        <FlowStrip
          taskId={task.id}
          target={{ kind: "step", runId: runId, seq }}
          offersNextStep={false}
        />
        <MergeHeldBanner
          taskId={task.id}
          runId={runId}
          seq={seq}
          merge={merge}
        />
        <JoinBlock merge={merge} />
      </>
    );
  }
  if (step.kind !== "script") {
    return (
      <StepNotice
        taskId={task.id}
        taskTitle={task.title}
        runId={runId}
        seq={seq}
        step={step}
        message={
          MESSAGES[neverAnswered ? "FLOW_STEP.STOPPED" : "FLOW_STEP.NO_SESSION"]
            .text
        }
      />
    );
  }
  return (
    <StepWork
      task={task}
      runId={runId}
      seq={seq}
      attempt={attempt}
      run={run}
      step={step}
      neverRan={neverAnswered ? "FLOW_STEP.STOPPED" : "FLOW_STEP.NEVER_RAN"}
    />
  );
}

function StepWork({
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
          {titleOf(step, { round: run.round, ofRun })}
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

function VariantStepLeft({ task, left }: { task: Task; left: LeftVariant }) {
  const { target } = left;
  return target.kind === "session" &&
    task.sessions.some(({ id }) => id === target.sessionId) ? (
    <Navigate {...stepLink(task.id, target)} replace />
  ) : (
    <VariantLeft task={task} left={left} />
  );
}

function asksIn({ suspension }: FlowRun, { kind }: FlowRunStep): boolean {
  return suspension !== null || kind === "ask" || kind === "choose";
}

function bodyOf(
  task: Task,
  { run, step }: { run: FlowRun; step: FlowRunStep },
): ReactNode {
  if (run.suspension !== null) {
    return (
      <OnceWorktreeBack task={task}>
        <DecisionStage taskId={task.id} run={run} />
      </OnceWorktreeBack>
    );
  }
  return run.answer !== null &&
    (step.kind === "ask" || step.kind === "choose") ? (
    <AnsweredStage
      taskId={task.id}
      sessions={task.sessions}
      run={run}
      step={step}
      answer={run.answer}
    />
  ) : null;
}

function askedMessageOf(
  { stop }: Pick<FlowRun, "stop">,
  neverAnswered: boolean,
): string {
  if (neverAnswered) {
    return MESSAGES["FLOW_STEP.STOPPED"].text;
  }
  return MESSAGES[
    stop?.kind === "needs" ? "FLOW_STEP.NOT_ASKED" : "FLOW_STEP.OVER"
  ].text;
}

function subFlowMessageOf(step: SubFlowStep): string {
  if (step.foreach) {
    return MESSAGES["FLOW_STEP.SUB_FLOW_ITEMS"].text;
  }
  if (step.status === null || step.status === "running") {
    return MESSAGES["FLOW_STEP.SUB_FLOW_WAITING"].text;
  }
  return step.status === "failed"
    ? MESSAGES["FLOW_STEP.SUB_FLOW_NOT_STARTED"].text
    : MESSAGES["FLOW_STEP.SUB_FLOW_NOT_HERE"].text;
}

function FlowStepWork({
  taskId,
  taskTitle,
  runId,
  seq,
  step,
}: {
  taskId: string;
  taskTitle: string;
  runId: string;
  seq: number;
  step: SubFlowStep;
}) {
  const { sub, loading } = useSubFlowOf({ taskId, runId, seq });
  const onNow = sub?.steps.at(-1);
  if (onNow !== undefined) {
    return <Navigate {...stepLink(taskId, onNow.target)} replace />;
  }
  if (loading) {
    return <LoadingIndicator />;
  }
  return (
    <StepNotice
      taskId={taskId}
      taskTitle={taskTitle}
      runId={runId}
      seq={seq}
      step={step}
      message={subFlowMessageOf(step)}
    />
  );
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
      <StepLogBar step={script} />
    </>
  );
}
