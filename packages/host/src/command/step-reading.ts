import type { ReadingHost } from "@repo/host/command/command-plan";
import {
  type Column,
  details,
  oneLine,
  quoted,
  table,
} from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type { NamedStep } from "@repo/host/command/run-names";
import {
  choiceText,
  failureIn,
  needOf,
  runGone,
  type RunNow,
} from "@repo/host/command/run-reading";
import { isPast, stepState } from "@repo/host/command/run-state";
import type { FlowRun, StepAttempt, StepRun } from "@repo/sdk";

export interface StepNow extends RunNow {
  readonly stepRun: StepRun;
  readonly kind: string;
  readonly does: string;
}

type RecordedAnswer = NonNullable<FlowRun["answer"]>;

const ATTEMPT_COLUMNS: readonly Column<StepAttempt>[] = [
  { head: "attempt", cell: ({ attempt }) => attempt },
  { head: "state", cell: ({ status }) => status },
  { head: "failure", cell: ({ failure }) => failure },
  { head: "exit", cell: ({ exitCode }) => exitCode },
  { head: "started", cell: ({ startedAt }) => startedAt },
];

const ANSWERERS: Readonly<Record<RecordedAnswer["kind"], string>> = {
  person: "you",
  step: "a judge step",
  script: "a notify script",
};

function answererSaid({
  kind,
  by,
  via,
  script,
  at,
  note,
}: RecordedAnswer): string {
  const where = via ?? script;
  return [
    by ?? ANSWERERS[kind],
    ...(where === null ? [] : [`through ${where}`]),
    `at ${at}`,
    ...(note === null ? [] : [`with the note ${quoted(note)}`]),
  ].join(", ");
}

export class StepReading {
  public constructor(
    private readonly host: Pick<ReadingHost, "flow" | "script">,
  ) {}

  public async read({ runId, seq }: NamedStep): Promise<StepNow> {
    const [played, read] = await Promise.all([
      this.host.flow.stepsOfRun({ runId }),
      this.host.flow.runStep({ runId, seq }),
    ]);
    const step =
      played?.steps.find(({ stepRuns }) =>
        stepRuns.some((one) => one.seq === seq),
      ) ?? null;
    const stepRun = step?.stepRuns.find((one) => one.seq === seq) ?? null;
    if (played === null || read === null || step === null || stepRun === null) {
      throw runGone();
    }
    return {
      taskId: read.taskId,
      failure: await failureIn(this.host, {
        kind: step.kind,
        seq,
        run: read.run,
      }),
      run: read.run,
      stepId:
        stepRun.item === null ? step.id : `${step.id}/${stepRun.item.label}`,
      steps: played.steps,
      inputs: played.inputs,
      stepRun,
      kind: step.kind,
      does: step.does,
    };
  }
}

export function stepText(now: StepNow, title: string): string {
  const { stepRun, run, steps, kind, does } = now;
  const { target, item, answer, outputs, attempts } = stepRun;
  const isHere = !isPast(steps, stepRun.seq);
  const need = isHere ? needOf(now) : null;
  const rounds = steps.flatMap(({ stepRuns }) =>
    stepRuns.some(({ seq }) => seq === stepRun.seq)
      ? stepRuns.map(({ round }) => round + 1)
      : [],
  );
  return [
    details([
      ["step", title],
      ["kind", kind],
      ["does", does],
      ["state", stepState(stepRun.status)],
      ...(Math.max(...rounds) === 1
        ? []
        : [
            [
              "round",
              `${String(stepRun.round + 1)}/${String(Math.max(...rounds))}`,
            ] as const,
          ]),
      ...(item === null
        ? []
        : [
            [
              "part",
              `${item.label} (${String(item.index + 1)}/${String(item.count)})`,
            ] as const,
          ]),
      ...(target.kind === "session"
        ? [["session", shortIdOf(target.sessionId)] as const]
        : []),
      ["answer", run.answer?.choice ?? answer],
      ...(run.answer === null
        ? []
        : [["answered by", answererSaid(run.answer)] as const]),
      ["started", stepRun.startedAt],
      ["ended", stepRun.endedAt],
    ]),
    ...(need === null
      ? []
      : [
          [
            need.text,
            ...(need.command === null ? [] : [`Next: ${need.command}`]),
          ].join("\n"),
        ]),
    ...(isHere ? choiceText(run) : []),
    ...(outputs.length === 0
      ? []
      : [
          `outputs:\n${outputs.map(({ key, value }) => `  ${key}=${oneLine(value)}`).join("\n")}`,
        ]),
    ...(attempts.length < 2
      ? []
      : [table(attempts, { columns: ATTEMPT_COLUMNS, none: "" })]),
    ...(stepRun.variants === null
      ? []
      : [
          table(stepRun.variants, {
            none: "No variant.",
            columns: [
              { head: "variant", cell: ({ label }) => label },
              { head: "state", cell: ({ status }) => status },
              { head: "kept", cell: ({ kept }) => kept },
              { head: "failure", cell: ({ failure }) => failure },
            ],
          }),
        ]),
  ].join("\n\n");
}
