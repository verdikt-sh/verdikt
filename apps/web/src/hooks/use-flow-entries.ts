import type { TaskRun, TaskRunStep } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";

import { useRerunStep } from "~/api/flow.mutations";
import { useFlowRun } from "~/api/flow.queries";
import { useTaskList } from "~/api/task.queries";
import { useMissingWorktree } from "~/api/worktree-presence.queries";
import { useAdvanceFlow } from "~/hooks/use-advance-flow";
import {
  currentSessionOf,
  type FlowEntry,
  type FlowEntryId,
  stepSessionEntries,
  taskFlowEntries,
  taskRunOf,
} from "~/lib/flow-entries";
import { notifyFailure } from "~/lib/notify";
import { stepLink } from "~/lib/step-link";

export type FlowSubject = { taskId: string; sessionId: string | null };

export type FlowEntries = {
  flowName: string | null;
  entries: readonly FlowEntry[];
  run: (id: FlowEntryId) => void;
};

function stepOf(
  run: TaskRun | null,
  sessionId: string | null,
): TaskRunStep | null {
  if (run === null || sessionId === null) {
    return null;
  }
  return (
    run.steps.findLast(
      ({ target }) =>
        target.kind === "session" && target.sessionId === sessionId,
    ) ?? null
  );
}

function sessionOf({
  run,
  step,
  onSession,
}: {
  run: TaskRun | null;
  step: TaskRunStep | null;
  onSession: boolean;
}): string | null {
  if (onSession) {
    return step?.target.kind === "session" ? step.target.sessionId : null;
  }
  return run === null ? null : currentSessionOf(run);
}

export function useFlowEntries(
  subject: FlowSubject | null,
  runs: readonly TaskRun[],
): FlowEntries {
  const run = subject === null ? null : taskRunOf(runs, subject.taskId);
  const onSession = subject !== null && subject.sessionId !== null;
  const step = stepOf(run, subject?.sessionId ?? null);
  const sessionId = sessionOf({ run, step, onSession });
  const flow = useFlowRun(sessionId);
  const task =
    useTaskList().data?.tasks.find(({ id }) => id === subject?.taskId) ?? null;
  const worktreeReady = useMissingWorktree(task) === null;
  const { advance } = useAdvanceFlow();
  const rerun = useRerunStep();
  const navigate = useNavigate();
  const entries =
    run === null
      ? []
      : onSession
        ? step === null
          ? []
          : stepSessionEntries({ run, step, flow })
        : taskFlowEntries({ run, flow, worktreeReady });
  return {
    flowName: run?.flowName ?? null,
    entries,
    run: (id) => {
      const entry = entries.find((each) => each.id === id);
      if (run === null || entry === undefined) {
        return;
      }
      if (entry.link !== null) {
        void navigate(entry.link);
      } else if (id === "next-step" && sessionId !== null && flow !== null) {
        advance(sessionId, flow);
      } else if (id === "rerun-step" && step !== null) {
        void rerun.mutateAsync({ runId: run.runId, seq: step.seq }).then(
          ({ target }) => {
            if (target !== null) {
              void navigate(stepLink(run.taskId, target));
            }
          },
          (error: unknown) => {
            notifyFailure(error, "FLOW.STEP_NOT_RERUN");
          },
        );
      }
    },
  };
}
