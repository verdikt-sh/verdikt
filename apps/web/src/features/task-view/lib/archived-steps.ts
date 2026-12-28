import type {
  AgentName,
  Amount,
  StepRun,
  StepScriptRunRow,
  StepTarget,
  StepWithRuns,
  SubFlowRun,
  TaskCost,
  TaskRunStep,
} from "@repo/sdk";

import {
  type ConversationLoss,
  type ConversationPlace,
  lossOf,
  opensAt,
} from "~/lib/conversation-place";
import { formatCount } from "~/lib/format";
import { openedRunOf } from "~/lib/opened-run";
import { sessionsOf } from "~/lib/run-sessions";
import { type RunLook, statusLook } from "~/lib/run-status";
import {
  failureOf,
  sameTarget,
  stepLabel,
  type StepLine,
  subFlowAt,
} from "~/lib/step-runs";
import { attemptAmount, lineAmounts, summedAmount } from "~/lib/task-amount";

export type KeptOfRun = {
  sessions: ReadonlyMap<string, ConversationPlace>;
  logs: ReadonlySet<number>;
};

export type ArchivedStepKind = "session" | "log" | "approval";

export type ArchivedStepRow = {
  key: string;
  level: "step" | "run" | "sub";
  number: number | null;
  kind: ArchivedStepKind | null;
  name: string;
  state: string;
  look: RunLook | null;
  agent: AgentName | null;
  spentMs: number | null;
  amount: Amount | null;
  opens: { target: StepTarget; attempt: number | null } | null;
  lost: ConversationLoss | null;
};

type RunCost = { runId: string; cost: TaskCost | null };

type StepShown = {
  step: StepWithRuns;
  line: StepLine;
  kept: KeptOfRun;
  spent: RunCost;
};

type SessionRow = Pick<ArchivedStepRow, "key" | "level" | "name" | "state"> & {
  sessionId: string;
};

type Played = { startedAt: string; endedAt: string | null };

const EARLIER = "Earlier session";

export function keptOfRun(
  sessions: ReadonlyMap<string, ConversationPlace>,
  {
    scripts,
    toolSteps,
  }: { scripts: readonly StepScriptRunRow[]; toolSteps: readonly number[] },
): KeptOfRun {
  return {
    sessions,
    logs: new Set([...scripts.map(({ seq }) => seq), ...toolSteps]),
  };
}

function placeOf(target: StepTarget, kept: KeptOfRun): ConversationPlace {
  return target.kind === "session"
    ? (kept.sessions.get(target.sessionId) ?? "not-here")
    : kept.logs.has(target.seq)
      ? "here"
      : "not-here";
}

export function spentMs(played: readonly Played[]): number | null {
  const spans = played
    .flatMap(({ startedAt, endedAt }) =>
      endedAt === null
        ? []
        : [{ from: Date.parse(startedAt), to: Date.parse(endedAt) }],
    )
    .toSorted((one, other) => one.from - other.from);
  if (spans.length === 0) return null;
  let total = 0;
  let reached = -Infinity;
  for (const { from, to } of spans) {
    total += Math.max(0, to - Math.max(from, reached));
    reached = Math.max(reached, to);
  }
  return total;
}

function keepsLog({ kind }: StepWithRuns): boolean {
  return kind === "script" || kind === "tool";
}

function kindOf(step: StepWithRuns, line: StepLine): ArchivedStepKind {
  return step.kind === "ask" || step.kind === "choose" ? "approval" : line.kind;
}

function failureTextOf(step: StepWithRuns): string | null {
  return (
    step.stepRuns.at(-1)?.attempts.at(-1)?.failure ??
    step.stepRuns.map(failureOf).findLast((failure) => failure !== null) ??
    null
  );
}

function stateOf(step: StepWithRuns, line: StepLine): string {
  const failure = step.status === "failed" ? failureTextOf(step) : null;
  if (failure !== null) return failure;
  const answer = step.stepRuns.at(-1)?.answer ?? null;
  if (kindOf(step, line) === "approval" && answer !== null) {
    return `Answered ${answer}`;
  }
  return line.note === null ? line.state : `${line.state} · ${line.note}`;
}

function opensOf(
  { target, attempt }: { target: StepTarget | null; attempt: number | null },
  { kept, writesLog }: { kept: KeptOfRun; writesLog: boolean },
): Pick<ArchivedStepRow, "opens" | "lost"> {
  if (target === null) return { opens: null, lost: null };
  const place = placeOf(target, kept);
  return {
    opens: opensAt(place) ? { target, attempt } : null,
    lost: target.kind === "session" || writesLog ? lossOf(place) : null,
  };
}

function sessionRow(
  { sessionId, ...row }: SessionRow,
  kept: KeptOfRun,
): ArchivedStepRow {
  return {
    ...row,
    number: null,
    kind: null,
    agent: null,
    look: null,
    spentMs: null,
    amount: null,
    ...opensOf(
      { target: { kind: "session", sessionId }, attempt: null },
      { kept, writesLog: false },
    ),
  };
}

function playedAt(
  stepRuns: readonly StepRun[],
  { seq, attempt }: { seq: number; attempt: number | null },
): readonly Played[] {
  const stepRun = stepRuns.find((candidate) => candidate.seq === seq);
  if (stepRun === undefined) return [];
  return attempt === null
    ? [stepRun]
    : stepRun.attempts.filter((candidate) => candidate.attempt === attempt);
}

function unlistedSessionRows(
  { step, line, kept }: Omit<StepShown, "spent">,
  opened: StepTarget | null,
): ArchivedStepRow[] {
  const listed = [
    opened,
    ...(line.listsRuns ? line.stepRuns.map(({ target }) => target) : []),
    ...(line.variants ?? []).map(({ target }) => target),
  ].flatMap((target) => (target?.kind === "session" ? [target.sessionId] : []));
  const seen = new Set(listed);
  return step.stepRuns.flatMap((stepRun) =>
    [...sessionsOf([stepRun])]
      .filter((sessionId) => !seen.has(sessionId))
      .map((sessionId) => {
        seen.add(sessionId);
        return sessionRow(
          {
            key: `${line.id}/session/${sessionId}`,
            level: "run",
            name: `Round ${formatCount(stepRun.round + 1)}`,
            state: EARLIER,
            sessionId,
          },
          kept,
        );
      }),
  );
}

function runRowsOf({
  step,
  line,
  kept,
  spent: { runId, cost },
}: StepShown): ArchivedStepRow[] {
  const reads = { kept, writesLog: keepsLog(step) };
  const amounts = lineAmounts(cost, { runId, stepRuns: line.stepRuns });
  const none = { number: null, kind: null, agent: null } as const;
  const runs = line.listsRuns
    ? line.stepRuns.map((stepRun, index): ArchivedStepRow => ({
        ...none,
        key: `${line.id}/${stepRun.key}`,
        level: "run",
        name: stepRun.label,
        state: stepRun.note,
        look: stepRun.look,
        spentMs: spentMs(playedAt(step.stepRuns, stepRun)),
        amount: amounts[index] ?? null,
        ...opensOf(stepRun, reads),
      }))
    : [];
  const variants = (line.variants ?? []).map(
    ({ rank, label, note, look, target, seq }): ArchivedStepRow => ({
      ...none,
      key: `${line.id}/variant/${String(rank)}`,
      level: "run",
      name: label,
      state: note,
      look,
      spentMs: spentMs(
        step.stepRuns.filter(
          (stepRun) => target !== null && sameTarget(stepRun.target, target),
        ),
      ),
      amount:
        seq === null
          ? null
          : attemptAmount(cost, { runId, seq, attempt: null, earlier: [] }),
      ...opensOf({ target, attempt: null }, reads),
    }),
  );
  return [...runs, ...variants];
}

export function archivedStepRows({
  step,
  line,
  kept,
  spent,
}: StepShown): ArchivedStepRow[] {
  const kind = kindOf(step, line);
  const inside = runRowsOf({ step, line, kept, spent });
  const opened =
    kind === "approval" || step.kind === "flow" || step.kind === "merge"
      ? null
      : openedRunOf(step);
  return [
    {
      key: line.id,
      level: "step",
      number: line.index + 1,
      kind,
      name: line.name,
      state: stateOf(step, line),
      look: line.look,
      agent: step.agent,
      spentMs: kind === "approval" ? null : spentMs(step.stepRuns),
      amount: summedAmount(
        lineAmounts(spent.cost, {
          runId: spent.runId,
          stepRuns: line.stepRuns,
        }),
      ),
      ...opensOf(
        { target: opened, attempt: null },
        { kept, writesLog: keepsLog(step) },
      ),
    },
    ...inside,
    ...unlistedSessionRows({ step, line, kept }, opened),
  ];
}

export function subFlowsOf(
  step: StepWithRuns,
  runSteps: readonly TaskRunStep[],
): SubFlowRun[] {
  return step.stepRuns.flatMap(({ seq }) => subFlowAt(runSteps, seq) ?? []);
}

export function subStepRows(
  sub: SubFlowRun,
  { kept, cost }: { kept: KeptOfRun; cost: TaskCost | null },
): ArchivedStepRow[] {
  return sub.steps.flatMap((step) => {
    const look = statusLook(step.status);
    const name = stepLabel(step.stepId, step);
    const row: ArchivedStepRow = {
      key: `${sub.runId}/${String(step.seq)}`,
      level: "sub",
      number: null,
      kind: null,
      name,
      state: failureOf(step) ?? look.label,
      look,
      agent: step.agent,
      spentMs: null,
      amount: attemptAmount(cost, {
        runId: sub.runId,
        seq: step.seq,
        attempt: null,
        earlier: [],
      }),
      ...opensOf(
        { target: step.target, attempt: null },
        { kept, writesLog: false },
      ),
    };
    return [
      row,
      ...step.earlierSessionIds.map((sessionId) =>
        sessionRow(
          {
            key: `${row.key}/${sessionId}`,
            level: "sub",
            name,
            state: EARLIER,
            sessionId,
          },
          kept,
        ),
      ),
    ];
  });
}
