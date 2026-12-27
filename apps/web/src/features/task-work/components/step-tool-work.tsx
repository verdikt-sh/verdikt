import type { FlowRun, FlowRunStep, Task, ToolGiven } from "@repo/sdk";

import { useTaskRuns } from "~/api/flow.queries";
import { HeaderTitle } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { StatusGlyph } from "~/components/status-glyph";
import { WorktreeFailed } from "~/components/worktree-failed";
import {
  type StepCall,
  useStepToolCall,
} from "~/features/task-work/api/tool-step.queries";
import { FlowStrip } from "~/features/task-work/components/flow-strip";
import { ScriptLog } from "~/features/task-work/components/script-log";
import { StepLaunch } from "~/features/task-work/components/step-launch";
import { StepLogBar } from "~/features/task-work/components/step-log-bar";
import { StepHeader } from "~/features/task-work/components/step-notice";
import { WorkLine } from "~/features/task-work/components/work-switch";
import { stepTitleOf } from "~/features/task-work/lib/step-title";
import {
  toolCommand,
  toolStepEnding,
  toolStepWord,
} from "~/features/task-work/lib/tool-step";
import { useRetryWorktree } from "~/hooks/use-retry-worktree";
import { MESSAGES } from "~/lib/messages";
import { flowRunSuffix } from "~/lib/run-title";

type ToolStep = Extract<FlowRunStep, { kind: "tool" }>;
type NeverRan = "FLOW_STEP.STOPPED" | "FLOW_STEP.NEVER_RAN";
type Played = { step: ToolStep; attempt: number | null };
type Glyph = "needs-input" | "working" | "failed" | "idle";

const NO_LOG = { lines: [], dropped: 0, next: 0 };

const CALL_GLYPHS = {
  waiting: "working",
  running: "working",
  passed: "idle",
  failed: "failed",
  refused: "failed",
} as const satisfies Record<NonNullable<StepCall["call"]>["status"], Glyph>;

function givenOf(step: ToolStep): ToolGiven {
  return {
    values: Object.fromEntries(
      Object.entries(step.with ?? {}).map(([name, value]) => [name, [value]]),
    ),
    arguments: step.arguments ?? [],
  };
}

function isUnderWay({ step, attempt }: Played): boolean {
  return (
    attempt === null &&
    (step.status === "running" || step.status === "suspended")
  );
}

function glyphOf({ call, failure }: StepCall, played: Played): Glyph {
  if (played.attempt === null && played.step.status === "canceled") {
    return "idle";
  }
  if (call?.status === "passed" && failure !== null) return "failed";
  if (played.attempt === null && played.step.status === "suspended") {
    return "needs-input";
  }
  if (call !== null) return CALL_GLYPHS[call.status];
  if (isUnderWay(played)) return "working";
  return played.step.status === "failed" ? "failed" : "idle";
}

function missingOf(
  { step, attempt }: Played,
  neverRan: NeverRan,
): string | null {
  if (attempt !== null) return MESSAGES["FLOW_STEP.LOG_NOT_KEPT"].text;
  if (step.status === null) return null;
  return MESSAGES[
    step.status === "interrupted" ? "FLOW_STEP.STOPPED_BEFORE" : neverRan
  ].text;
}

export function StepToolWork({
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
  step: ToolStep;
  neverRan: NeverRan;
}) {
  const { id: taskId, title: taskTitle, worktree } = task;
  const ofRun = flowRunSuffix(useTaskRuns([taskId]), runId);
  const worktreeRetry = useRetryWorktree(task);
  const played = { step, attempt };
  const read = useStepToolCall({ taskId, runId, seq, attempt });
  const limited = run.stop?.kind === "limit" && attempt === null;
  return (
    <>
      <StepHeader taskId={taskId} taskTitle={taskTitle}>
        <HeaderTitle>
          {stepTitleOf(step.id, { round: run.round, ofRun })}
        </HeaderTitle>
        <StatusGlyph status={limited ? "needs-input" : glyphOf(read, played)} />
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
            running={isUnderWay(played) && worktree.status === "ready"}
            starting={!read.loading && read.call === null}
          >
            <StepToolBody
              read={read}
              played={played}
              missing={missingOf(played, neverRan)}
            />
          </StepLaunch>
        )}
      </section>
    </>
  );
}

function StepToolBody({
  read,
  played,
  missing,
}: {
  read: StepCall;
  played: Played;
  missing: string | null;
}) {
  const { step, attempt } = played;
  if (read.loading) return <LoadingIndicator />;
  if (read.call !== null) {
    return <CalledTool read={read} call={read.call} />;
  }
  if (isUnderWay(played) || (step.status === "failed" && attempt === null)) {
    return <ToolNotCalled step={step} failure={read.failure} />;
  }
  return missing === null ? (
    <LoadingIndicator />
  ) : (
    <WorkLine>{missing}</WorkLine>
  );
}

function ToolNotCalled({
  step,
  failure,
}: {
  step: ToolStep;
  failure: string | null;
}) {
  const running = step.status !== "failed";
  const text = failure ?? MESSAGES["TOOL.NOT_RUN"].text;
  return (
    <>
      <ScriptLog
        source={{
          name: step.tool,
          command: toolCommand(step.tool, givenOf(step)),
          log: NO_LOG,
          head: null,
          ending: running ? null : { text, tone: "error", details: [] },
          running,
        }}
      />
      <StepLogBar
        ended={running ? null : "did not start"}
        startedAt={null}
        endedAt={null}
      />
    </>
  );
}

function CalledTool({
  read: { followed, failed, failure },
  call,
}: {
  read: StepCall;
  call: NonNullable<StepCall["call"]>;
}) {
  if (failed && followed === null) {
    return <WorkLine>{MESSAGES["TOOL.RUN_NOT_READ"].text}</WorkLine>;
  }
  const detail = followed?.call ?? null;
  const log = followed ?? NO_LOG;
  const running = call.status === "running" || call.status === "waiting";
  const startedAt = call.startedAt ?? call.createdAt;
  return (
    <>
      <ScriptLog
        source={{
          name: call.name,
          command: toolCommand(call.name, call.given),
          log,
          head: detail?.runsIn ?? null,
          ending:
            detail === null
              ? null
              : toolStepEnding(detail, {
                  lines: log.lines,
                  stepFailure: failure,
                }),
          running,
        }}
      />
      <StepLogBar
        ended={running ? null : toolStepWord(call)}
        startedAt={call.status === "refused" ? null : startedAt}
        endedAt={call.endedAt}
      />
    </>
  );
}
