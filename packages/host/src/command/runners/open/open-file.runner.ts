import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type { OpenFileInput } from "@repo/sdk";

const WAYS = ["editor", "default-app", "file-manager"] as const;

function wayOf(asked: string | null): OpenFileInput["with"] {
  const found = WAYS.find((way) => way === asked) ?? null;
  if (asked !== null && found === null) {
    throw mistyped(
      `--with takes one of ${WAYS.join(", ")}.`,
      "verdikt help open file",
    );
  }
  return found;
}

export class OpenFileRunner implements CommandRunner<"open file"> {
  public async plan({
    words,
    options,
    shared,
    at: { names },
  }: RunnerInput<"open file">): Promise<CommandPlan> {
    const { id } =
      shared.task === null
        ? await names.own("task")
        : await names.find("task", shared.task);
    return {
      kind: "do",
      calls: [
        planned("openIn.openFile", {
          input: { taskId: id, path: words.file, with: wayOf(options.with) },
          about: { title: words.file },
        }),
      ],
      after: (answers) => {
        const [opened] = answers.flatMap((answer) =>
          isAnswerOf("openIn.openFile", answer) ? [answer.output] : [],
        );
        if (opened?.outcome === "not-found") {
          throw new CommandRefusal({
            code: "COMMAND.NO_SUCH_FILE",
            message: `The worktree of this task has no file ${quoted(words.file)}.`,
            help: `verdikt file list --task ${shortIdOf(id)}`,
          });
        }
        return Promise.resolve({
          data: opened ?? null,
          text: `Opened ${quoted(words.file)}${opened?.name === undefined || opened.name === null ? "" : ` in ${opened.name}`}.`,
        });
      },
    };
  }
}
