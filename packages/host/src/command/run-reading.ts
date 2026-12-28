import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import type { ReadingHost } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import {
  type Column,
  details,
  oneLine,
  quoted,
  shellWord,
  table,
} from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import {
  mergeNeed,
  type OpenMerge,
  type RunNeed,
} from "@repo/host/command/run-merge";
import {
  currentIn,
  type PlayedStep,
  runState,
  stepState,
} from "@repo/host/command/run-state";
import type {
  FlowRun,
  RouteStop,
  StepRun,
  StepScriptRun,
  StepsOfRun,
  StepWithRuns,
  Suspension,
} from "@repo/sdk";

export interface StepFailure {
  readonly ending: StepScriptRun["ending"];
  readonly script: string | null;
  readonly exitCode: number | null;
  readonly lastLine: string | null;
}

export interface RunNow {
  readonly taskId: string;
  readonly failure: StepFailure | null;
  readonly run: FlowRun;
  readonly stepId: string;
  readonly steps: readonly StepWithRuns[];
  readonly inputs: StepsOfRun["inputs"];
}

interface StepRow {
  readonly step: StepWithRuns;
  readonly last: StepRun | null;
}

interface NeedPlace {
  readonly stepId: string;
  readonly runId: string;
}

const STEP_COLUMNS: readonly Column<StepRow>[] = [
  { head: "step", cell: ({ step }) => step.id },
  { head: "kind", cell: ({ step }) => step.kind },
  { head: "does", cell: ({ step }) => step.does },
  { head: "state", cell: ({ step }) => stepState(step.status) },
  { head: "answer", cell: ({ last }) => last?.answer ?? null },
  {
    head: "outputs",
    cell: ({ last }) =>
      last?.outputs.map(({ key, value }) => `${key}=${value}`).join(", ") ??
      null,
  },
];

function askedBy(
  suspension: Suspension,
  { stepId, runId }: NeedPlace,
): RunNeed {
  const step = `${shellWord(stepId)} --run ${shortIdOf(runId)}`;
  if (suspension.kind === "approval") {
    return {
      text: `${quoted(stepId)} waits for an approval of: ${suspension.payload}`,
      command: `verdikt step approve ${step}`,
    };
  }
  if (suspension.kind === "choice") {
    const kept = suspension.variants.flatMap(({ label, ruledOut }) =>
      ruledOut === null ? [label] : [],
    );
    return {
      text: `${quoted(stepId)} waits for a choice: ${suspension.question ?? "which variant to keep"} One of: ${kept.join(", ")}.`,
      command: `verdikt step answer ${shellWord(stepId)} <variant> --run ${shortIdOf(runId)}`,
    };
  }
  const fields = suspension.fields.map(
    ({ name, required }) => `${name}${required ? "" : " (optional)"}`,
  );
  return {
    text: [
      `${quoted(stepId)} asks: ${suspension.question}`,
      `One of: ${suspension.buttons.join(", ")}.`,
      ...(fields.length === 0 ? [] : [`Fields: ${fields.join(", ")}.`]),
    ].join(" "),
    command: [
      `verdikt step answer ${shellWord(stepId)} <answer>`,
      ...suspension.fields.flatMap(({ name, required }) =>
        required ? [`--field ${name}=<value>`] : [],
      ),
      `--run ${shortIdOf(runId)}`,
    ].join(" "),
  };
}

function missingFrom(
  missing: readonly string[],
  { stepId, runId }: NeedPlace,
): RunNeed {
  return {
    text: `${quoted(stepId)} did not give: ${missing.join(", ")}.`,
    command: `verdikt step enter ${shellWord(stepId)} ${missing[0] ?? "<output>"} <value> --run ${shortIdOf(runId)}`,
  };
}

export function changedScript(script: string | null): string {
  return `${script ?? "The script"} in the folder of the task is not the version this run started with, so it did not run. Put the file back, or commit your version and start another run from that branch: verdikt task new /<flow> --branch <branch>`;
}

function failedOn(
  failure: StepFailure | null,
  { stepId, runId }: NeedPlace,
): RunNeed {
  const step = `${shellWord(stepId)} --run ${shortIdOf(runId)}`;
  if (failure === null) {
    return {
      text: `${quoted(stepId)} failed.`,
      command: `verdikt step rerun ${step}`,
    };
  }
  const { exitCode, lastLine, ending, script } = failure;
  if (ending === "changed") {
    return {
      text: changedScript(script),
      command: `verdikt step rerun ${step}, once the file is put back`,
    };
  }
  return {
    text: `${quoted(stepId)} failed${exitCode === null ? "" : ` with exit ${String(exitCode)}`}${lastLine === null ? "." : `: ${oneLine(lastLine)}`}`,
    command: `verdikt step logs ${step}, then verdikt step rerun ${step}`,
  };
}

function stoppedOn(
  stop: Exclude<RouteStop, { kind: "failed" }>,
  { stepId, runId }: NeedPlace,
): RunNeed {
  const run = `--run ${shortIdOf(runId)}`;
  if (stop.kind === "paused") {
    return {
      text: "It is paused.",
      command: `verdikt run resume ${shortIdOf(runId)}`,
    };
  }
  if (stop.kind === "limit") {
    return {
      text: `${quoted(stepId)} reached its limit of ${String(stop.max)} rounds.`,
      command: `verdikt step round ${shellWord(stepId)} ${run}`,
    };
  }
  if (stop.kind === "needs") {
    return {
      text: `${quoted(stepId)} needs what these steps did not give: ${stop.steps.join(", ")}.`,
      command: `verdikt step skip ${shellWord(stepId)} ${run}`,
    };
  }
  return {
    text:
      stop.answer === null
        ? `${quoted(stepId)} gave no answer.`
        : `${quoted(stepId)} answered ${quoted(stop.answer)}, which leads nowhere.`,
    command: `verdikt step rerun ${shellWord(stepId)} ${run}`,
  };
}

export function openMergeOf({
  run: { runId, conflict },
  steps,
}: Pick<RunNow, "run" | "steps">): OpenMerge | null {
  if (conflict === null) {
    return null;
  }
  return (
    steps
      .flatMap(({ id, stepRuns }) =>
        stepRuns.flatMap(({ seq, merge }) =>
          seq === conflict.seq && merge !== null
            ? [{ stepId: id, runId, conflict, merge }]
            : [],
        ),
      )
      .at(0) ?? null
  );
}

function nextFrom({ run, steps }: RunNow): string | null {
  const target = steps
    .flatMap(({ stepRuns }) => stepRuns)
    .find(({ seq }) => seq === run.seq)?.target;
  return target?.kind === "session"
    ? `verdikt run next --session ${shortIdOf(target.sessionId)}`
    : null;
}

export function needOf(now: RunNow): RunNeed | null {
  const { run, stepId } = now;
  const place = { stepId, runId: run.runId };
  if (run.status === "success" || run.status === "canceled") {
    return null;
  }
  const open = openMergeOf(now);
  const held = open === null ? null : mergeNeed(open);
  if (held !== null) {
    return held;
  }
  if (run.suspension !== null) {
    return askedBy(run.suspension, place);
  }
  if (run.stop !== null) {
    return run.stop.kind === "failed"
      ? failedOn(now.failure, place)
      : stoppedOn(run.stop, place);
  }
  if (run.missing.length > 0) {
    return missingFrom(run.missing, place);
  }
  if (run.paused) {
    return stoppedOn({ kind: "paused" }, place);
  }
  if (run.status === "failed" && now.failure !== null) {
    return failedOn(now.failure, place);
  }
  if (run.status === "interrupted" || run.status === "failed") {
    return {
      text: `${quoted(stepId)} was cut.`,
      command: `verdikt step ${run.continues ? "continue" : "rerun"} ${shellWord(stepId)} --run ${shortIdOf(run.runId)}`,
    };
  }
  return run.status === "waiting" && !run.done
    ? {
        text: `It waits after ${quoted(stepId)} for someone to go on.`,
        command: nextFrom(now),
      }
    : null;
}

function needLines(now: RunNow): string[] {
  const need = needOf(now);
  return need === null
    ? []
    : [need.text, ...(need.command === null ? [] : [`Next: ${need.command}`])];
}

export function stateOf(now: Pick<RunNow, "run" | "steps">): string {
  return runState({
    ...now.run,
    isHeld: openMergeOf(now)?.merge.phase === "held",
  });
}

export function inputsLine(inputs: StepsOfRun["inputs"]): string {
  return inputs.map(({ name, value }) => `${name}=${value}`).join(", ");
}

export function choiceText({ suspension }: FlowRun): string[] {
  if (suspension?.kind !== "choice") {
    return [];
  }
  const { variants, suggested, reasons } = suspension;
  return [
    table(variants, {
      none: "No variant.",
      columns: [
        { head: "variant", cell: ({ label }) => label },
        { head: "rank", cell: ({ rank }) => rank },
        { head: "score", cell: ({ score }) => score },
        {
          head: "note",
          cell: ({ label, ruledOut }) =>
            ruledOut ?? (label === suggested ? "suggested" : null),
        },
        { head: "why", cell: ({ why }) => why.join(" ") },
      ],
    }),
    ...(reasons.length === 0 ? [] : [`Why: ${reasons.map(oneLine).join(" ")}`]),
  ];
}

export function runLine(now: RunNow): string {
  const { run, stepId } = now;
  return [
    `${quoted(run.flowName)} (${shortIdOf(run.runId)}): ${stateOf(now)}, at ${quoted(stepId)}.`,
    ...needLines(now),
  ].join("\n");
}

export function runText(now: RunNow): string {
  const { run, stepId, taskId, steps, inputs } = now;
  return [
    details([
      ["run", shortIdOf(run.runId)],
      ["flow", run.flowName],
      ["task", shortIdOf(taskId)],
      ...(inputs.length === 0 ? [] : [["inputs", inputsLine(inputs)] as const]),
      ["state", stateOf(now)],
      ["at", stepId],
      ...(run.parent === null
        ? []
        : [
            [
              "part of",
              `${run.parent.flowName} (${shortIdOf(run.parent.runId)}), step ${run.parent.stepId}`,
            ] as const,
          ]),
    ]),
    ...(needOf(now) === null ? [] : [needLines(now).join("\n")]),
    ...choiceText(run),
    table(
      steps.map((step) => ({ step, last: step.stepRuns.at(-1) ?? null })),
      { columns: STEP_COLUMNS, none: "No step." },
    ),
  ].join("\n\n");
}

export function runGone(): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.RUN_GONE",
    message: "This run is not here.",
    help: "verdikt run list --all",
  });
}

function nameOfPlay({ step: { id }, stepRun: { item } }: PlayedStep): string {
  return item === null ? id : `${id}/${item.label}`;
}

export async function failureIn(
  host: Pick<ReadingHost, "script">,
  { kind, seq, run }: { kind: string; seq: number; run: FlowRun },
): Promise<StepFailure | null> {
  const hasFailed = run.stop?.kind === "failed" || run.status === "failed";
  if (!hasFailed || kind !== "script") {
    return null;
  }
  const played = await host.script.step({
    runId: run.runId,
    seq,
    attempt: null,
  });
  return (
    played && {
      ending: played.ending,
      script: played.script,
      exitCode: played.exitCode,
      lastLine:
        played.log.lines.findLast(({ text }) => text.trim() !== "")?.text ??
        null,
    }
  );
}

export class RunReading {
  public constructor(
    private readonly host: Pick<ReadingHost, "flow" | "script">,
  ) {}

  public async read(runId: string): Promise<RunNow> {
    const now = await this.begun(runId);
    if (now === null) {
      throw new CommandRefusal({
        code: "COMMAND.RUN_NOT_BEGUN",
        message: "This run has not begun: its task is still being prepared.",
        help: `verdikt run show ${shortIdOf(runId)}`,
        exit: COMMAND_EXIT.stillWorking,
      });
    }
    return now;
  }

  public async begun(runId: string): Promise<RunNow | null> {
    const played = await this.host.flow.stepsOfRun({ runId });
    if (played === null) {
      throw runGone();
    }
    const { steps, inputs } = played;
    const at = currentIn(steps);
    if (at === null) {
      return null;
    }
    const read = await this.host.flow.runStep({ runId, seq: at.stepRun.seq });
    if (read === null) {
      throw runGone();
    }
    return {
      taskId: read.taskId,
      failure: await failureIn(this.host, {
        kind: at.step.kind,
        seq: at.stepRun.seq,
        run: read.run,
      }),
      run: read.run,
      stepId: nameOfPlay(at),
      steps,
      inputs,
    };
  }
}
