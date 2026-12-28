import {
  COMMAND_EXIT,
  type CommandExit,
} from "@repo/host/command/command-exit";
import type {
  AskedQuestion,
  CommandPlan,
  CommandRunner,
  RunnerInput,
} from "@repo/host/command/command-plan";
import { questionText } from "@repo/host/command/question-text";

const WAIT_MS = 100_000;

const SAID: Readonly<
  Record<NonNullable<AskedQuestion["settlement"]>["outcome"], string>
> = {
  done: "The user said yes, and it is done.",
  denied: "The user said no. Do not try again another way.",
  failed: "The user said yes, but it failed.",
  gone: "The question was withdrawn. Nothing was done.",
};

function exitOf({ settlement }: AskedQuestion): CommandExit {
  if (settlement === null) {
    return COMMAND_EXIT.personNeeded;
  }
  return settlement.outcome === "done"
    ? COMMAND_EXIT.done
    : COMMAND_EXIT.refused;
}

export class QuestionShowRunner implements CommandRunner<"question show"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"question show">): Promise<CommandPlan> {
    const byDefault = at.actor.kind === "person" ? null : WAIT_MS;
    const asked = await at.question(
      words.question,
      shared.wait ? (shared.timeoutMs ?? byDefault) : 0,
    );
    const { settlement, text, details } = asked;
    const read =
      settlement === null
        ? `${await questionText(at.host, asked)}\n`
        : [`${text}.`, ...details].join("\n");
    const said =
      settlement === null
        ? "The user has not answered yet."
        : SAID[settlement.outcome];
    return {
      kind: "show",
      output: {
        data: asked,
        text: [read, said, settlement?.message ?? ""]
          .filter((line) => line !== "")
          .join("\n"),
        exit: exitOf(asked),
      },
    };
  }
}
