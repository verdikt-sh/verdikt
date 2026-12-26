import type {
  FlowRun,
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

import { capitalized } from "~/lib/capitalized";
import { runsInSession } from "~/lib/flow-step";
import {
  formatCount,
  formatCounted,
  formatDuration,
  type Noun,
} from "~/lib/format";
import { messageText } from "~/lib/message-text";
import { stepLook, waitingSubFlowOf } from "~/lib/run-look";
import { formatSessions, sessionsOf } from "~/lib/run-sessions";
import { type RunLook, statusLook } from "~/lib/run-status";
import {
  hasEarlierAttempts,
  playedAttempts,
  type PlayedAttempt,
} from "~/lib/step-attempts";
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
  key: string;
  seq: number;
  attempt: number | null;
  label: string;
  pick: string;
  note: string;
  status: StepStatus;
  look: RunLook;
  target: StepTarget | null;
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
  shown: string;
  stepRuns: StepRunLine[];
};

export type LeftVariant = { variant: RunVariant; target: StepTarget };

type Joined = {
  stepRuns: readonly StepRun[];
  scripts: readonly StepScriptRunRow[];
  subFlows: ReadonlyMap<number, SubFlowRun>;
};

type Placed = { step: StepWithRuns; played: PlayedAttempt };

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

function exitText(exitCode: number | null): string | null {
  return exitCode === null ? null : `exit ${formatCount(exitCode)}`;
}

function scriptRunAt(
  { scripts }: Pick<Joined, "scripts">,
  { stepRun, attempt }: Pick<PlayedAttempt, "stepRun" | "attempt">,
): StepScriptRunRow | undefined {
  return scripts.findLast(
    (script) =>
      script.seq === stepRun.seq &&
      (attempt === null || script.attempt === attempt),
  );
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
      .flatMap((run) => [run, ...run.steps.flatMap(({ sub }) => sub ?? [])])
      .find((run) => run.runId === runId)
      ?.steps.find((candidate) => candidate.seq === seq)?.merge ?? null
  );
}

export function conflictedMergeOf(
  runs: readonly TaskRun[],
  run: Pick<FlowRun, "runId" | "conflict"> | null,
): TaskRunStep["merge"] {
  return run?.conflict
    ? mergeAt(runs, { runId: run.runId, seq: run.conflict.seq })
    : null;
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
  const count = playedAttempts(step).length;
  if (step.stepRuns.some((stepRun) => stepRun.item !== null)) {
    return formatCounted(step.stepRuns.length, ITEM);
  }
  if (count < 2) return null;
  if (step.session === null || hasEarlierAttempts(step)) {
    return formatCounted(count, RUN);
  }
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

function endedNote(
  { status, exitCode, startedAt, endedAt }: PlayedAttempt,
  script: StepScriptRunRow | undefined,
): string {
  const exit = exitText(script?.exitCode ?? exitCode);
  if (status === null) {
    return exit ?? messageText("FLOW_STEP.END_NOT_KEPT");
  }
  const ran = script ?? { startedAt, endedAt };
  const end = exit ?? statusLook(status).label;
  return status === "failed" && exit !== null && ran.endedAt !== null
    ? `${end} · ${durationText(ran.startedAt, ran.endedAt)}`
    : end;
}

function stepRunNote({ step, played }: Placed, joined: Joined): string {
  const { stepRun, status, attempt } = played;
  if (status === "running") return statusLook(status).label;
  if (step.session === null) {
    return endedNote(played, scriptRunAt(joined, played));
  }
  if (attempt !== null || hasEarlierAttempts(step)) {
    return stepRun.answer !== null && attempt === null
      ? stepRun.answer
      : endedNote(played, undefined);
  }
  if (sessionCount(step) > 1 || stepRun.item !== null) {
    return stepRun.answer ?? statusLook(status).label;
  }
  const before = joined.stepRuns.findLast((other) => other.seq < stepRun.seq);
  if (before === undefined) return statusLook(status).label;
  const after = `after ${stepLabel(before.stepId, before)}`;
  return before.answer === null ? after : `${after} asked for ${before.answer}`;
}

function placeLabel({ step, played }: Placed): string {
  const { stepRun, number } = played;
  const run = `run ${formatCount(number)}`;
  if (stepRun.item !== null) {
    const label = stepLabel(step.id, stepRun);
    return stepRun.attempts.length > 1 ? `${label} · ${run}` : label;
  }
  return step.session === null || hasEarlierAttempts(step)
    ? capitalized(run)
    : `Round ${formatCount(number)}`;
}

function stepRunLabel(placed: Placed): string {
  const { step, played } = placed;
  if (
    played.stepRun.item === null &&
    step.session !== null &&
    !hasEarlierAttempts(step) &&
    sessionCount(step) > 1
  ) {
    return stepLabel(step.id, played.stepRun);
  }
  return placeLabel(placed);
}

function stepRunLines(step: StepWithRuns, joined: Joined): StepRunLine[] {
  return playedAttempts(step).map((played) => {
    const { stepRun, attempt, status } = played;
    const sub =
      attempt === null ? (joined.subFlows.get(stepRun.seq) ?? null) : null;
    const waiting =
      status === null ? null : waitingSubFlowOf([{ status, sub }]);
    return {
      key: `${formatCount(stepRun.seq)}/${attempt === null ? "last" : String(attempt)}`,
      seq: stepRun.seq,
      attempt,
      label: stepRunLabel({ step, played }),
      pick: placeLabel({ step, played }),
      note: waiting?.look.label ?? stepRunNote({ step, played }, joined),
      status,
      look: status === null ? statusLook(null) : stepLook({ status, sub }),
      target: played.target,
      live: status === "running" && waiting === null,
      at: played.endedAt ?? played.startedAt,
    };
  });
}

function listsRuns(step: StepWithRuns, stepRuns: readonly StepRunLine[]) {
  return (
    variantsOf(step) === null &&
    (stepRuns.length > 1 ||
      step.stepRuns.some((stepRun) => stepRun.item !== null))
  );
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
    scripts,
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
    const stepRuns = stepRunLines(step, joined);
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
          ? live || last === undefined || variantsOf(step) !== null
            ? null
            : exitText(
                scriptRunAt(joined, { stepRun: last, attempt: null })
                  ?.exitCode ?? null,
              )
          : sessionNote(run.steps, index),
      pill: pillOf(step),
      live,
      at:
        last === undefined
          ? null
          : live
            ? last.startedAt
            : (last.endedAt ?? last.startedAt),
      stepRuns,
      listsRuns: listsRuns(step, stepRuns),
      variants: variantLines(step, joined.subFlows),
      keepFailure: keepFailureOf(step),
    };
  });
}

function latestAttempts(run: StepsOfRun): StepsOfRun {
  return {
    ...run,
    steps: run.steps.map((step) => ({
      ...step,
      stepRuns: step.stepRuns.map((stepRun) => ({
        ...stepRun,
        attempts: stepRun.attempts.slice(-1),
      })),
    })),
  };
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
  const line = stepLines({ run: latestAttempts(run), scripts, runSteps: [] })[
    index
  ];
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
    shown: shown.key,
    stepRuns: line.stepRuns,
  };
}
