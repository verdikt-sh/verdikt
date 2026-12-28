import type { CardDone } from "@repo/host/command/card-runner";
import {
  type CallAnswer,
  type CallPath,
  type CommandOutput,
  isAnswerOf,
  type OutputAt,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";

export function settledOr(
  field: string,
  message: string,
): (answers: readonly CallAnswer[]) => Promise<CommandOutput | null> {
  return (answers) => {
    const isSettled = answers.every(
      ({ output }) => Reflect.get(Object(output), field) === true,
    );
    return isSettled
      ? Promise.resolve(null)
      : Promise.reject(
          new CommandRefusal({ code: "COMMAND.NOT_DONE", message }),
        );
  };
}

export interface ToldCalls<Path extends CallPath> {
  readonly path: Path;
  readonly text: (output: OutputAt<Path>, done: CardDone) => string;
}

export function told<Path extends CallPath>({
  path,
  text,
}: ToldCalls<Path>): (done: CardDone) => Promise<CommandOutput | null> {
  return (done) => {
    const [output] = done.answers.flatMap((answer) =>
      isAnswerOf(path, answer) ? [answer] : [],
    );
    return Promise.resolve(
      output === undefined
        ? null
        : { data: output.output, text: text(output.output, done) },
    );
  };
}
