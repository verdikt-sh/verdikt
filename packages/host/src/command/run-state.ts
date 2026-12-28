import type { FlowRun, RouteStop, StepRun, StepWithRuns } from "@repo/sdk";

export interface RunStanding {
  readonly status: FlowRun["status"];
  readonly stop: RouteStop | null;
  readonly paused: boolean;
  readonly isHeld: boolean;
}

export interface PlayedStep {
  readonly step: StepWithRuns;
  readonly stepRun: StepRun;
}

const WAITS: ReadonlySet<string> = new Set(["suspended", "waiting"]);
const STILL: ReadonlySet<string> = new Set([...WAITS, "interrupted"]);

export function runState({
  status,
  stop,
  paused,
  isHeld,
}: RunStanding): string {
  if (paused) {
    return "paused";
  }
  return isHeld ||
    (stop !== null && stop.kind !== "failed") ||
    WAITS.has(status)
    ? "needs you"
    : status;
}

export function stepState(status: StepWithRuns["status"]): string {
  if (status === null) {
    return "not reached";
  }
  return WAITS.has(status) ? "needs you" : status;
}

function playedIn(steps: readonly StepWithRuns[]): PlayedStep[] {
  return steps
    .flatMap((step) => step.stepRuns.map((stepRun) => ({ step, stepRun })))
    .toSorted((left, right) => right.stepRun.seq - left.stepRun.seq);
}

export function currentIn(steps: readonly StepWithRuns[]): PlayedStep | null {
  const played = playedIn(steps);
  const [latest = null] = played;
  return (
    played.find(({ stepRun }) => STILL.has(stepRun.status)) ??
    played.find(
      ({ step, stepRun }) =>
        step.id === latest?.step.id &&
        stepRun.round === latest.stepRun.round &&
        stepRun.status === "failed",
    ) ??
    latest
  );
}

export function isPast(steps: readonly StepWithRuns[], seq: number): boolean {
  const played = playedIn(steps);
  const [latest = null] = played;
  const asked = played.find(({ stepRun }) => stepRun.seq === seq) ?? null;
  return (
    latest !== null &&
    asked !== null &&
    !STILL.has(asked.stepRun.status) &&
    (asked.step.id !== latest.step.id ||
      asked.stepRun.round !== latest.stepRun.round)
  );
}
