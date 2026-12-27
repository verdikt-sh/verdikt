import { failureOf } from "@repo/host/command/command-failure";
import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { flowPlace } from "@repo/host/command/flow-place";
import type { ExceptionCode } from "@repo/sdk/exception-codes";

const NOT_OPENED = "TOOL.FILE_NOT_OPENED" satisfies ExceptionCode;

export class ToolCreateRunner implements CommandRunner<"tool create"> {
  public async plan({
    words: { name },
    options,
    at,
  }: RunnerInput<"tool create">): Promise<CommandPlan> {
    const { repoId } = await flowPlace(at, { ...options, what: "tool" });
    const undo = `Created ${quoted(name)}. Undo: verdikt tool delete ${shellWord(name)}`;
    return {
      kind: "do",
      calls: [
        planned("tool.createFile", {
          input: { repoId, name },
          about: { title: name },
        }),
      ],
      failed: (error) => {
        const { code, message } = failureOf(error);
        return Promise.resolve(
          code === NOT_OPENED
            ? new CommandRefusal({
                code,
                message: `${undo}\nIts editor did not open: ${message}`,
                help: "verdikt open list",
              })
            : error,
        );
      },
      after: (answers) => {
        const [created] = answers.flatMap((answer) =>
          isAnswerOf("tool.createFile", answer) ? [answer.output] : [],
        );
        return Promise.resolve(
          created === undefined
            ? null
            : { data: created, text: `${undo}\nIts file: ${created.shown}` },
        );
      },
    };
  }
}
