import { ToolCommandDomainService } from "@repo/core/modules/tool/tool.service";
import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import { reviewScripts } from "@repo/host/command/script-review";
import { callEnded } from "@repo/host/command/tool-call-text";
import { toolLine, ToolNames } from "@repo/host/command/tool-names";
import type { ToolDetail } from "@repo/sdk";

const LOADS_OUTSIDE =
  ", which loads files outside .verdikt/tools that this does not cover";

function reviewOf({ name, secrets, approval }: ToolDetail) {
  return {
    name: `The tool ${name}${secrets.length === 0 ? "" : `, which receives the secrets ${secrets.join(", ")}`}${approval.loadsOutside ? LOADS_OUTSIDE : ""}`,
    content: approval.content,
    diff: approval.diff,
  };
}

export class ToolRunRunner implements CommandRunner<"tool run"> {
  private readonly commands = new ToolCommandDomainService();

  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"tool run">): Promise<CommandPlan> {
    const tool = await new ToolNames(at).read(words.tool, options);
    const { detail, repoId, title } = tool;
    if (detail.problem !== null) {
      throw new CommandRefusal({
        code: "COMMAND.TOOL_BROKEN",
        message: `The tool ${quoted(title)} cannot run: ${detail.problem.reason}`,
        help: `verdikt tool check ${shellWord(title)}`,
      });
    }
    const { given, problem } = this.commands.givenOf(detail.inputs, words.args);
    if (given === null) {
      throw mistyped(problem, `verdikt tool show ${shellWord(title)}`);
    }
    const isTrusted = detail.trust === "trusted";
    if (!isTrusted) {
      reviewScripts(at, [reviewOf(detail)]);
    }
    if (!isTrusted && !options.trust) {
      throw new CommandRefusal({
        code: "COMMAND.SCRIPTS_NOT_TRUSTED",
        message: `Nobody trusted the tool ${quoted(title)} ${detail.trust === "changed" ? "since it changed" : "yet"}.`,
        help: [
          toolLine("run --trust", tool),
          ...words.args.map(shellWord),
        ].join(" "),
      });
    }
    return {
      kind: "do",
      calls: [
        planned("tool.run", {
          input: {
            repoId,
            name: detail.name,
            shown: {
              level: detail.level,
              fingerprint: detail.approval.fingerprint,
            },
            trusts: !isTrusted,
            given,
          },
          about: { title },
        }),
      ],
      after: async (answers) => {
        const [ran] = answers.flatMap((answer) =>
          isAnswerOf("tool.run", answer) ? [answer.output.answer] : [],
        );
        if (ran?.kind !== "started") {
          throw new CommandRefusal({
            code: "COMMAND.CHANGED",
            message: `The tool ${quoted(title)} changed since. Nothing ran.`,
            help: "Run the command again.",
          });
        }
        at.say(
          `Runs as the call ${shortIdOf(ran.callId)}. To stop it: verdikt tool stop ${shortIdOf(ran.callId)}`,
          { callId: ran.callId },
        );
        return callEnded(at, ran.callId);
      },
    };
  }
}
