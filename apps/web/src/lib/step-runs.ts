import type {
  RunStatus,
  StepRun,
  StepScriptRunRow,
  StepsOfRun,
  StepStatus,
  StepTarget,
  StepWithRuns,
  SubFlowRun,
  SubStep,
  TaskRun,
  TaskRunStep,
} from "@repo/sdk";

import { runsInSession } from "~/lib/flow-step";
import {
  formatCount,
  formatCounted,
  formatDuration,
  type Noun,
} from "~/lib/format";
import { stepLook, waitingSubFlowOf } from "~/lib/run-look";
import { formatSessions, sessionsOf } from "~/lib/run-sessions";
import { type RunLook, statusLook } from "~/lib/run-status";
import {
  joinOf,
  lastRoundOf,
  type RunVariant,
  variantCountOf,
  type VariantLine,
  variantLines,
  variantPlaying,
  variantsOf,
} from "~/lib/step-variants";

export type StepRunLine = {
  seq: number;
  label: string;
  pick: string;
  note: string;
  status: RunStatus;
  look: RunLook;
  target: StepTarget;
  live: boolean;
  at: string;
};

export type StepLine = {
  index: number;
  id: string;
  name: string;
  kind: "session" | "log";
  status: StepStatus;
  look: RunLook;
  state: string;
  note: string | null;
  pill: string | null;
  live: boolean;
  at: string | null;
  stepRuns: StepRunLine[];
  listsRuns: boolean;
  variants: VariantLine[] | null;
  keepFailure: string | null;
};

export type StepRunsAt = {
  stepId: string;
  kind: StepLine["kind"];
  title: string;
  stepRuns: StepRunLine[];
};

export type LeftVariant = { variant: RunVariant; target: StepTarget };

type Joined = {
  stepRuns: readonly StepRun[];
  scripts: ReadonlyMap<number, StepScriptRunRow>;
  subFlows: ReadonlyMap<number, SubFlowRun>;
};

type Placed = {
  step: StepWithRuns;
  stepRun: StepRun;
  place: number;
};

const ITEM: Noun = { one: "item", other: "items" };
const RUN: Noun = { one: "run", other: "runs" };
const ROUND: Noun = { one: "round", other: "rounds" };

export function subFlowAt(
  steps: readonly TaskRunStep[],
  seq: number | null,
): SubFlowRun | null {
  return steps.find((step) => step.seq === seq)?.sub ?? null;
}

export function runStepNameOf(
  step: Pick<StepWithRuns, "id" | "kind" | "does">,
): string {
  return step.kind === "workflow" ? step.does : step.id;
}

export function stepLabel(title: string, step: SubStep): string {
  const round = step.looped
    ? `${title} · ${formatCount(step.round + 1)}`
    : title;
  return step.item === null ? round : `${round} · ${step.item.label}`;
}

export function roundText(
  step: { max: number | null },
  stepRun: { round: number },
): string {
  const round = formatCount(stepRun.round + 1);
  if (step.max !== null && stepRun.round <= step.max)
    return `round ${round} of ${formatCount(step.max + 1)}`;
  return stepRun.round > 0 ? `round ${round}` : "";
}

export function withRound(name: string, round: string): string {
  return [name, round].filter((part) => part !== "").join(" · ");
}

function durationText(from: string, to: string): string {
  return formatDuration(new Date(to).getTime() - new Date(from).getTime());
}

function sessionCount(step: StepWithRuns): number {
  return sessionsOf(step.stepRuns).size;
}

function shares(step: StepWithRuns, other: StepWithRuns): boolean {
  const mine = sessionsOf(step.stepRuns);
  return [...sessionsOf(other.stepRuns)].some((session) => mine.has(session));
}

function exitText(script: StepScriptRunRow | undefined): string | null {
  return script?.exitCode === null || script === undefined
    ? null
    : `exit ${formatCount(script.exitCode)}`;
}

function sessionNote(
  steps: readonly StepWithRuns[],
  index: number,
): string | null {
  const step = steps[index];
  if (step === undefined) return null;
  const before = steps.slice(0, index);
  if (step.session === "reuse") {
    const opener = before.find((other) => shares(step, other));
    return opener === undefined ? null : `reuses the session of ${opener.id}`;
  }
  if (step.session === "fork") {
    const forked = before.findLast((other) => other.session !== null);
    return forked === undefined ? null : `forks the session of ${forked.id}`;
  }
  const taker = steps
    .slice(index + 1)
    .find((other) => other.session === "reuse" && shares(step, other));
  return taker === undefined ? null : `same session as ${taker.id}`;
}

export function leftVariantAt(
  runs: readonly TaskRun[],
  { runId, seq }: { runId: string; seq: number },
): LeftVariant | null {
  const step = runs
    .find((run) => run.runId === runId)
    ?.steps.find((candidate) => candidate.seq === seq);
  const variant = step?.variants?.find(
    (candidate) => candidate.seq === seq && candidate.kept === "not-kept",
  );
  return step === undefined || variant === undefined
    ? null
    : { variant, target: step.target };
}

export function mergeAt(
  runs: readonly TaskRun[],
  { runId, seq }: { runId: string; seq: number },
): TaskRunStep["merge"] {
  return (
    runs
      .find((run) => run.runId === runId)
      ?.steps.find((candidate) => candidate.seq === seq)?.merge ?? null
  );
}

function playsAVariant(step: TaskRunStep | undefined): boolean {
  return step?.variants?.some((variant) => variant.seq === step.seq) ?? false;
}

function sameTarget(one: StepTarget, other: StepTarget): boolean {
  return one.kind === "session"
    ? other.kind === "session" && one.sessionId === other.sessionId
    : other.kind === "step" &&
        one.runId === other.runId &&
        one.seq === other.seq;
}

export function variantPartAt(
  runs: readonly TaskRun[],
  target: StepTarget,
): "parent" | "variant" | null {
  const steps = runs.flatMap((run) => run.steps);
  const listed = steps.find((step) => sameTarget(step.target, target));
  if (listed !== undefined || target.kind === "session") {
    return playsAVariant(listed) ? "variant" : null;
  }
  const after = runs
    .find((run) => run.runId === target.runId)
    ?.steps.find((step) => step.seq > target.seq);
  return playsAVariant(after) ? "parent" : null;
}

export function failureOf({
  status,
  keepFailure,
}: Pick<SubStep, "status" | "keepFailure">): string | null {
  return status === "canceled" ? null : keepFailure;
}

function keepFailureOf(step: StepWithRuns): string | null {
  const failed = lastRoundOf(step).find(
    (stepRun) => failureOf(stepRun) !== null,
  );
  return failed?.keepFailure ?? null;
}

function pillOf(step: StepWithRuns): string | null {
  const variants = variantsOf(step);
  if (variants !== null) return variantCountOf(variants, joinOf(step));
  const count = step.stepRuns.length;
  if (step.stepRuns.some((stepRun) => stepRun.item !== null)) {
    return formatCounted(count, ITEM);
  }
  if (count < 2) return null;
  if (step.session === null) return formatCounted(count, RUN);
  const sessions = sessionCount(step);
  return sessions > 1 ? formatSessions(sessions) : formatCounted(count, ROUND);
}

export function stepState(
  step: { status: StepStatus; max: number | null },
  last: { round: number } | undefined,
): string {
  const round =
    step.status === "running" && last !== undefined
      ? roundText(step, last)
      : "";
  return round === "" ? statusLook(step.status).label : round;
}

function stepRunNote(
  { step, stepRun }: Placed,
  { stepRuns, scripts }: Joined,
): string {
  if (stepRun.status === "running") return statusLook(stepRun.status).label;
  if (step.session === null) {
    const script = scripts.get(stepRun.seq);
    const exit = exitText(script) ?? statusLook(stepRun.status).label;
    return stepRun.status === "failed" &&
      script !== undefined &&
      script.endedAt !== null
      ? `${exit} · ${durationText(script.startedAt, script.endedAt)}`
      : exit;
  }
  if (sessionCount(step) > 1 || stepRun.item !== null) {
    return stepRun.answer ?? statusLook(stepRun.status).label;
  }
  const before = stepRuns.findLast((other) => other.seq < stepRun.seq);
  if (before === undefined) return statusLook(stepRun.status).label;
  const after = `after ${stepLabel(before.stepId, before)}`;
  return before.answer === null ? after : `${after} asked for ${before.answer}`;
}

function placeLabel({ step, stepRun, place }: Placed): string {
  if (stepRun.item !== null) return stepLabel(step.id, stepRun);
  return `${step.session === null ? "Run" : "Round"} ${formatCount(place + 1)}`;
}

function stepRunLabel(placed: Placed): string {
  const { step, stepRun } = placed;
  if (
    stepRun.item === null &&
    step.session !== null &&
    sessionCount(step) > 1
  ) {
    return stepLabel(step.id, stepRun);
  }
  return placeLabel(placed);
}

function listsRuns(step: StepWithRuns): boolean {
  return (
    variantsOf(step) === null &&
    (step.stepRuns.length > 1 ||
      step.stepRuns.some((stepRun) => stepRun.item !== null))
  );
}

function stepRunLines(step: StepWithRuns, joined: Joined): StepRunLine[] {
  return step.stepRuns.map((stepRun, place) => {
    const sub = joined.subFlows.get(stepRun.seq) ?? null;
    const waiting = waitingSubFlowOf([{ ...stepRun, sub }]);
    return {
      seq: stepRun.seq,
      label: stepRunLabel({ step, stepRun, place }),
      pick: placeLabel({ step, stepRun, place }),
      note:
        waiting?.look.label ?? stepRunNote({ step, stepRun, place }, joined),
      status: stepRun.status,
      look: stepLook({ ...stepRun, sub }),
      target: stepRun.target,
      live: stepRun.status === "running" && waiting === null,
      at: stepRun.endedAt ?? stepRun.startedAt,
    };
  });
}

export function stepLines({
  run,
  scripts,
  runSteps,
}: {
  run: StepsOfRun;
  scripts: readonly StepScriptRunRow[];
  runSteps: readonly TaskRunStep[];
}): StepLine[] {
  const joined: Joined = {
    stepRuns: run.steps
      .flatMap((step) => step.stepRuns)
      .toSorted((one, other) => one.seq - other.seq),
    scripts: new Map(scripts.map((script) => [script.seq, script])),
    subFlows: new Map(
      runSteps.flatMap(({ seq, sub }) => (sub === null ? [] : [[seq, sub]])),
    ),
  };
  return run.steps.map((step, index) => {
    const last = step.stepRuns.at(-1);
    const waiting = statusLook(step.status).over
      ? null
      : waitingSubFlowOf(
          step.stepRuns.map((stepRun) => ({
            ...stepRun,
            sub: joined.subFlows.get(stepRun.seq) ?? null,
          })),
        );
    const live = step.status === "running" && waiting === null;
    return {
      index,
      id: step.id,
      name: runStepNameOf(step),
      kind: runsInSession(step) ? "session" : "log",
      status: step.status,
      look: waiting?.look ?? statusLook(step.status),
      state:
        waiting?.look.label ?? variantPlaying(step) ?? stepState(step, last),
      note:
        step.session === null
          ? live || last === undefined
            ? null
            : exitText(joined.scripts.get(last.seq))
          : sessionNote(run.steps, index),
      pill: pillOf(step),
      live,
      at:
        last === undefined
          ? null
          : live
            ? last.startedAt
            : (last.endedAt ?? last.startedAt),
      stepRuns: stepRunLines(step, joined),
      listsRuns: listsRuns(step),
      variants: variantLines(step, joined.subFlows),
      keepFailure: keepFailureOf(step),
    };
  });
}

export function stepRunsAt({
  run,
  scripts,
  seq,
}: {
  run: StepsOfRun;
  scripts: readonly StepScriptRunRow[];
  seq: number;
}): StepRunsAt | null {
  const index = run.steps.findIndex((step) =>
    step.stepRuns.some((stepRun) => stepRun.seq === seq),
  );
  const step = run.steps[index];
  const line = stepLines({ run, scripts, runSteps: [] })[index];
  const viewed = step?.stepRuns.find((stepRun) => stepRun.seq === seq);
  const shown = line?.stepRuns.find((stepRun) => stepRun.seq === seq);
  if (
    step === undefined ||
    line === undefined ||
    viewed === undefined ||
    shown === undefined ||
    line.stepRuns.length < 2
  ) {
    return null;
  }
  const round = roundText(step, viewed);
  return {
    stepId: step.id,
    kind: line.kind,
    title: round === "" ? shown.label : withRound(step.id, round),
    stepRuns: line.stepRuns,
  };
}
