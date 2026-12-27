import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { namedValues } from "@repo/host/command/named-values";
import { shortIdOf } from "@repo/host/command/object-names";
import { RunNames } from "@repo/host/command/run-names";
import { movedOr } from "@repo/host/command/run-outcome";
import { waitFor } from "@repo/host/command/started-work";
import { StepReading } from "@repo/host/command/step-reading";
import type { Suspension } from "@repo/sdk";

interface Answerable {
  readonly question: string;
  readonly answers: readonly string[];
  readonly fields: readonly string[];
  readonly required: readonly string[];
}

function answerable(suspension: Suspension | null): Answerable | null {
  if (suspension?.kind === "ask") {
    return {
      question: suspension.question,
      answers: suspension.buttons,
      fields: suspension.fields.map(({ name }) => name),
      required: suspension.fields.flatMap(({ name, required }) =>
        required ? [name] : [],
      ),
    };
  }
  if (suspension?.kind === "choice") {
    return {
      question: suspension.question ?? "Which variant to keep?",
      answers: suspension.variants.flatMap(({ label, ruledOut }) =>
        ruledOut === null ? [label] : [],
      ),
      fields: [],
      required: [],
    };
  }
  return null;
}

export class StepAnswerRunner implements CommandRunner<"step answer"> {
  public async plan({
    words,
    options,
    shared,
    line,
    at,
  }: RunnerInput<"step answer">): Promise<CommandPlan> {
    const step = await new RunNames(at).step(words.step, { shared });
    const { run } = await new StepReading(at.host).read(step);
    const help = `verdikt step show ${step.title} --run ${shortIdOf(step.runId)}`;
    const asked = run.seq === step.seq ? answerable(run.suspension) : null;
    if (asked === null) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_POSSIBLE_NOW",
        message: "This step asks nothing now.",
        help,
      });
    }
    const { answers, required } = asked;
    if (!answers.includes(words.answer)) {
      throw mistyped(
        `"${asked.question}" takes one of: ${answers.join(", ")}.`,
        help,
      );
    }
    const fields = namedValues(options.field, { option: "field", help });
    const unknown = Object.keys(fields).find(
      (name) => !asked.fields.includes(name),
    );
    if (unknown !== undefined) {
      throw mistyped(
        asked.fields.length === 0
          ? "This question has no field."
          : `This question has no field "${unknown}". It has: ${asked.fields.join(", ")}.`,
        help,
      );
    }
    const left = required.find((name) => (fields[name] ?? "").trim() === "");
    if (left !== undefined) {
      throw mistyped(`This answer needs --field ${left}=<value>.`, help);
    }
    const calls = [
      planned("flow.answerStep", {
        input: {
          runId: step.runId,
          seq: step.seq,
          answer: words.answer,
          fields,
        },
        about: {
          title: step.title,
          detail: [
            `${asked.question} Answer: ${words.answer}`,
            ...Object.entries(fields).map(
              ([name, value]) => `${name}: ${value}`,
            ),
          ].join("\n"),
        },
      }),
    ];
    const moved = movedOr("The answer could not be sent.");
    return {
      kind: "do",
      calls,
      lookAgain: waitFor(step.runId),
      started: () => ({ runId: step.runId }),
      after: (output, { waits }) =>
        moved({ answers: output, calls, line, at, waits }),
    };
  }
}
