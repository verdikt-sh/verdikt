import {
  type CommandPlan,
  type CommandRunner,
  type OutputAt,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { CommandRefusal, notFound } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { readRunCode } from "@repo/host/command/run-code";
import { variantDiffText } from "@repo/host/command/variant-text";

type FileDiff = NonNullable<OutputAt<"checkpoint.runCodeFile">>;

const UNSHOWN = {
  binary: "is a binary file: no line to show.",
  large: "is over 1 MB or 20,000 lines: too large to compare here.",
  "no-content": "is a link or another repo: no line to show.",
} as const;

function diffSaid(file: string, { kind, diff }: FileDiff): string {
  if (kind !== "lines") {
    return `${quoted(file)} ${UNSHOWN[kind]}`;
  }
  return diff === null ? "No difference." : variantDiffText(diff);
}

export class RunDiffRunner implements CommandRunner<"run diff"> {
  public async plan({
    words: { run: word, file },
    options,
    shared,
    at,
  }: RunnerInput<"run diff">): Promise<CommandPlan> {
    const { run, compared } = await readRunCode(at, { word, options, shared });
    const { code, said, since, words } = compared;
    if (!code.files.some(({ path }) => path === file)) {
      throw notFound(
        `The code of ${said} has no change in ${quoted(file)} since ${since}.`,
        `verdikt run code ${words}`,
      );
    }
    const read = await at.host.checkpoint.runCodeFile({
      taskId: run.taskId,
      from: code.from,
      to: code.to,
      path: file,
    });
    if (read === null) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_READ",
        message: `${quoted(file)} could not be read.`,
        help: `verdikt run code ${words}`,
      });
    }
    return show(read, diffSaid(file, read));
  }
}
