import type {
  FlowRun,
  FlowRunStep,
  RunMerge,
  StepTarget,
  Task,
  TaskRun,
} from "@repo/sdk";
import { Navigate, useParams, useSearch } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useAgentNames } from "~/api/agent.queries";
import { useFlowRunStep, useSubFlowOf, useTaskRuns } from "~/api/flow.queries";
import { useTaskList } from "~/api/task.queries";
import { NotFound } from "~/components/app-shell/not-found";
import { TaskInSpace } from "~/components/app-shell/other-space-page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { StatusGlyph } from "~/components/status-glyph";
import { WorkHere } from "~/components/work-title";
import { AnsweredStage } from "~/features/task-work/components/answered-stage";
import { DecisionStage } from "~/features/task-work/components/decision-stage";
import { FlowStrip } from "~/features/task-work/components/flow-strip";
import { JoinBlock } from "~/features/task-work/components/join-block";
import { MergeHeldBanner } from "~/features/task-work/components/merge-held-banner";
import { OnceWorktreeBack } from "~/features/task-work/components/once-worktree-back";
import {
  StepHeader,
  StepNotice,
} from "~/features/task-work/components/step-notice";
import { StepScriptWork } from "~/features/task-work/components/step-script-work";
import { StepToolWork } from "~/features/task-work/components/step-tool-work";
import { VariantLeft } from "~/features/task-work/components/variant-left";
import { WorkLine } from "~/features/task-work/components/work-switch";
import { type LeftVariant, leftVariantAt } from "~/lib/left-variants";
import { MESSAGES } from "~/lib/messages";
import { statusLook } from "~/lib/run-status";
import { stepLink } from "~/lib/step-link";
import { mergeAt, variantPartAt } from "~/lib/step-runs";

type SubFlowStep = Extract<FlowRunStep, { kind: "flow" }>;

function itemPlayedAt(
  runs: readonly TaskRun[],
  { runId, seq }: { runId: string; seq: number },
): StepTarget | null {
  const steps =
    [
      ...runs,
      ...runs.flatMap((run) => run.steps.flatMap(({ sub }) => sub ?? [])),
    ].find((run) => run.runId === runId)?.steps ?? [];
  const first = steps.find((step) => step.seq === seq + 1);
  if (first?.item?.index !== 0 || first.variants !== null) return null;
  const items = steps.filter(
    (step) =>
      step.item !== null &&
      step.stepId === first.stepId &&
      step.seq === first.seq + step.item.index,
  );
  const shown =
    items.find(({ status }) => status === "failed") ?? items.at(-1) ?? first;
  return shown.target;
}

export function StepWorkContainer() {
  const taskId = useParams({
    from: "/_app/tasks/$taskId/runs/$runId/steps/$seq",
    select: (params) => params.taskId,
  });
  return (
    <TaskInSpace taskId={taskId}>
      <StepWork />
    </TaskInSpace>
  );
}

function StepWork() {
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

function MergeJoin({ merge }: { merge: RunMerge }) {
  const agentNameOf = useAgentNames();
  const { agent } = merge.resolve;
  return (
    <JoinBlock
      merge={merge}
      agentName={agent === null ? undefined : agentNameOf(agent)}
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
        <MergeJoin merge={merge} />
      </>
    );
  }
  if (step.kind === "tool") {
    return (
      <StepToolWork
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
    <StepScriptWork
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
