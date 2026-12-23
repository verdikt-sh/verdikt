import type { SubFlowRun, TaskRun, TaskRunStep } from "@repo/sdk";

import { messageOf } from "~/lib/messages";
import { type RunLook, statusLook } from "~/lib/run-status";

type StepShown = Pick<TaskRunStep, "status"> & { sub?: SubFlowRun | null };

type RunShown = Pick<TaskRun, "status" | "stop" | "paused"> & {
  steps: readonly StepShown[];
};

export type WaitingSubFlow = {
  kind: "decision" | "waiting" | "paused" | "pausing";
  sub: SubFlowRun;
  look: RunLook;
};

const URGENCY: readonly RunLook["glyph"][] = [
  "failed",
  "needs-input",
  "paused",
];

function ownLook({ status, stop, paused }: RunShown): RunLook | null {
  const look = statusLook(status);
  if (look.over || status === "interrupted" || status === "suspended") {
    return look;
  }
  if (stop?.kind === "failed") return statusLook("failed");
  if (paused && status === "waiting" && stop?.kind !== "needs") {
    return statusLook("paused");
  }
  return stop === null ? null : look;
}

function kindOf(sub: SubFlowRun, look: RunLook): WaitingSubFlow["kind"] {
  if (look.glyph === "paused") {
    return sub.status === "waiting" ? "paused" : "pausing";
  }
  return ownLook(sub) === null ? "waiting" : "decision";
}

function waitingOn(sub: SubFlowRun): WaitingSubFlow | null {
  if (statusLook(sub.status).over) return null;
  const look = runLook(sub);
  if (look.glyph === "working") return null;
  const kind = kindOf(sub, look);
  const { text: label } =
    kind === "decision"
      ? messageOf("FLOW.SUB_FLOW_DECIDES_NAME")
      : messageOf("FLOW.SUB_FLOW_STATE_NAME", {
          state: look.label.toLowerCase(),
        });
  return { kind, sub, look: { ...look, label, over: false, stopped: false } };
}

export function waitingSubFlowOf(
  steps: readonly StepShown[],
): WaitingSubFlow | null {
  const waiting = steps.flatMap(({ status, sub = null }) =>
    sub === null || statusLook(status).over ? [] : (waitingOn(sub) ?? []),
  );
  return (
    waiting.toSorted(
      (one, other) =>
        URGENCY.indexOf(one.look.glyph) - URGENCY.indexOf(other.look.glyph),
    )[0] ?? null
  );
}

export function stepLook(step: StepShown): RunLook {
  return waitingSubFlowOf([step])?.look ?? statusLook(step.status);
}

export function runLook(run: RunShown): RunLook {
  const own = ownLook(run);
  if (own !== null) return own;
  const waiting = waitingSubFlowOf(run.steps);
  if (run.paused && waiting?.kind !== "decision") return statusLook("pausing");
  return waiting?.look ?? statusLook(run.status);
}

export function resumableRunOf(
  run: RunShown & Pick<TaskRun, "runId">,
): string | null {
  return pausedRunOf(run) ?? (run.paused ? run.runId : null);
}

export function pausedRunOf(
  run: RunShown & Pick<TaskRun, "runId">,
): string | null {
  if (runLook(run).glyph !== "paused") return null;
  return run.paused
    ? run.runId
    : (waitingSubFlowOf(run.steps)?.sub.runId ?? null);
}
