import type { FlowRun, FlowRunStep, StepScriptRun, Task } from "@repo/sdk";
import { Navigate, useParams, useSearch } from "@tanstack/react-router";

import {
  useFlowRunStep,
  useStepsOfRun,
  useSubFlowOf,
  useTaskRuns,
} from "~/api/flow.queries";
import { useTaskList } from "~/api/task.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { NotFound } from "~/components/app-shell/not-found";
import { HeaderTitle } from "~/components/app-shell/page";
import { TaskOpenIn } from "~/components/app-shell/task-open-in";
import { LoadingIndicator } from "~/components/loading-indicator";
import { StatusGlyph } from "~/components/status-glyph";
import { WorkTitle } from "~/components/work-title";
import { WorktreeFailed } from "~/components/worktree-failed";
import { useStepScriptRun } from "~/features/task-work/api/script.queries";
import { DecisionStage } from "~/features/task-work/components/decision-stage";
import { FlowStrip } from "~/features/task-work/components/flow-strip";
import { JoinBlock } from "~/features/task-work/components/join-block";
import { MergeHeldBanner } from "~/features/task-work/components/merge-held-banner";
import { ScriptLog } from "~/features/task-work/components/script-log";
import { StepLaunch } from "~/features/task-work/components/step-launch";
import { StepLogBar } from "~/features/task-work/components/step-log-bar";
import { StepScriptDiff } from "~/features/task-work/components/step-script-diff";
import { VariantLeft } from "~/features/task-work/components/variant-left";
import { WorkLine } from "~/features/task-work/components/work-switch";
import { stepScriptEnding } from "~/features/task-work/lib/script-end";
import { useRetryWorktree } from "~/hooks/use-retry-worktree";
import { runStepTitleOf } from "~/lib/flow-step";
import { formatCount } from "~/lib/format";
import { itemPlayedAt } from "~/lib/item-runs";
import { failureAt, laneAt } from "~/lib/lanes";
import { MESSAGES } from "~/lib/messages";
import { statusLook } from "~/lib/run-status";
import { stepLink } from "~/lib/step-link";
import { leftVariantAt, mergeAt, variantPartAt } from "~/lib/step-runs";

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

function runOf(round: number): string {
  return ` · run ${formatCount(round + 1)}`;
}

function glyphOf(step: StepScriptRun | null): "working" | "failed" | "idle" {
  if (step?.status === "running") {
    return "working";
  }
  return step?.status === "failed" ? "failed" : "idle";
}

function StepHeader({
  taskId,
  taskTitle,
  children,
}: {
  taskId: string;
  taskTitle: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <HeaderPortal slot="title">
        <span className="flex min-w-0 items-center gap-2">
          <WorkTitle taskId={taskId} title={taskTitle} />
          <span
            aria-hidden="true"
            className="shrink-0 text-intro-muted text-muted-foreground/50"
          >
            /
          </span>
          {children}
        </span>
      </HeaderPortal>
      <HeaderPortal slot="actions">
        <TaskOpenIn taskId={taskId} />
      </HeaderPortal>
    </>
  );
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
  const left = leftVariantAt(runs, { runId: params.runId, seq });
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
  if (task !== undefined && left !== null) {
    return <VariantLeft task={task} left={left} />;
  }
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
  const item = itemPlayedAt(runs, { runId: params.runId, seq });
  if (item !== null) {
    return <Navigate {...stepLink(params.taskId, item)} replace />;
  }
  const run = read.step?.run;
  const step = run?.steps[run.stepIndex];
  if (task === undefined || run === undefined || step === undefined) {
    return <NotFound />;
  }
  const neverAnswered = step.status === "canceled" && run.answer === null;
  if (
    run.suspension !== null ||
    step.kind === "ask" ||
    step.kind === "choose"
  ) {
    return (
      <StepNotice
        taskId={task.id}
        taskTitle={task.title}
        runId={params.runId}
        seq={seq}
        step={step}
        suspended={run.suspension === null ? null : run}
        message={askedMessageOf(run, neverAnswered)}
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
          <HeaderTitle>{step.id}</HeaderTitle>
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
  const worktreeRetry = useRetryWorktree(task);
  const { script, loading, failed } = useStepScriptRun(
    { runId, seq, attempt },
    { stepRuns: step.status === "running" },
  );
  return (
    <>
      <StepHeader taskId={taskId} taskTitle={taskTitle}>
        <HeaderTitle>
          {step.id}
          {script === null ? null : runOf(run.round)}
        </HeaderTitle>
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
    : MESSAGES[neverRan].text;
}

function askedMessageOf(
  { stop }: Pick<FlowRun, "stop">,
  neverAnswered: boolean,
): string {
  if (neverAnswered) {
    return MESSAGES["FLOW_STEP.STOPPED"].text;
  }
  return MESSAGES[
    stop?.kind === "needs" ? "FLOW_STEP.NOT_ASKED" : "FLOW_STEP.ASKED"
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

function StepNotice({
  taskId,
  taskTitle,
  runId,
  seq,
  step,
  message,
  suspended = null,
}: {
  taskId: string;
  taskTitle: string;
  runId: string;
  seq: number;
  step: FlowRunStep;
  message: string;
  suspended?: FlowRun | null;
}) {
  return (
    <>
      <StepHeader taskId={taskId} taskTitle={taskTitle}>
        <HeaderTitle>{runStepTitleOf(step)}</HeaderTitle>
        <StatusGlyph status={statusLook(step.status).glyph} />
      </StepHeader>
      <FlowStrip
        taskId={taskId}
        target={{ kind: "step", runId, seq }}
        offersNextStep={false}
      />
      {suspended === null ? (
        <section aria-label="Step" className="flex min-h-0 flex-1 flex-col">
          <WorkLine>{message}</WorkLine>
        </section>
      ) : (
        <DecisionStage taskId={taskId} run={suspended} />
      )}
    </>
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
