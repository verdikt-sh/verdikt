import { type CardDone, runIdIn } from "@repo/host/command/card-runner";
import {
  type CommandOutput,
  isAnswerOf,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { details, shellWord } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type { OutputState } from "@repo/sdk";

function stateText({ label, state, checks, rows }: OutputState): string {
  return details([
    ["output", label],
    ["state", state],
    ...(checks === null
      ? []
      : [
          [
            "checks",
            `${String(checks.passed)} passed, ${String(checks.running)} running, ${String(checks.failed)} failed`,
          ] as const,
        ]),
    ...rows.map((row) => [row.label, row.value] as const),
  ]);
}

export function outputRefreshed({
  answers,
  calls,
  line,
}: CardDone): Promise<CommandOutput | null> {
  const [answer] = answers.flatMap((one) =>
    isAnswerOf("script.refreshOutput", one) ? [one.output.answer] : [],
  );
  if (answer === undefined || answer === null) {
    const runId = runIdIn(calls[0]?.input);
    const run = runId === null ? "" : ` --run ${shortIdOf(runId)}`;
    throw new CommandRefusal({
      code: "COMMAND.NOT_POSSIBLE_NOW",
      message: "This output cannot be refreshed.",
      help: `verdikt step show ${shellWord(String(line.words.step))}${run}`,
    });
  }
  if (answer.kind === "failed") {
    const last = answer.last === null ? "" : `\n${stateText(answer.last)}`;
    throw new CommandRefusal({
      code: "COMMAND.REFRESH_FAILED",
      message: `The output could not be refreshed: ${answer.reason}.${last}`,
    });
  }
  return Promise.resolve({ data: answer, text: stateText(answer.state) });
}
