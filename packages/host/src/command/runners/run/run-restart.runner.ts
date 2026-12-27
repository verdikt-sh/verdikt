import { doneText } from "@repo/host/command/command-output";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal, notFound } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import {
  foregroundNote,
  restartCodeSaid,
} from "@repo/host/command/run-code-return";
import { RunNames } from "@repo/host/command/run-names";
import { movedOr } from "@repo/host/command/run-outcome";
import { refuseRestart } from "@repo/host/command/run-possible";
import { runGone } from "@repo/host/command/run-reading";
import { waitFor } from "@repo/host/command/started-work";

export class RunRestartRunner implements CommandRunner<"run restart"> {
  public async plan({
    words,
    options,
    shared,
    line,
    at,
  }: RunnerInput<"run restart">): Promise<CommandPlan> {
    const run = await new RunNames(at).run(null, shared);
    const read = await at.host.flow.stepsOfRun({ runId: run.id });
    if (read === null) {
      throw runGone();
    }
    const index = read.steps.findIndex(({ id }) => id === words.step);
    if (index === -1) {
      throw notFound(
        `The run has no step "${words.step}". It has: ${read.steps.map(({ id }) => id).join(", ")}.`,
        `verdikt run show ${shortIdOf(run.id)}`,
      );
    }
    refuseRestart(read.steps, { runId: run.id, step: words.step });
    const { taskId } = await new RunNames(at).played(run.id, {
      beforeRestart: null,
      shared,
    });
    const [code, running] = await Promise.all([
      at.host.checkpoint.restartCode({ runId: run.id, index }),
      foregroundNote(at, taskId),
    ]);
    if (code !== null && code.blocked !== null) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_POSSIBLE_NOW",
        message: `The run could not restart. ${code.blocked}`,
        help: `verdikt run show ${shortIdOf(run.id)}`,
      });
    }
    const calls = [
      planned("flow.restartRun", {
        input: { runId: run.id, index, args: options.args },
        about: {
          title: words.step,
          detail: code === null ? null : restartCodeSaid(code),
        },
      }),
    ];
    const moved = movedOr("The run could not restart.");
    return {
      kind: "do",
      preview: [
        `Would play the run again from ${quoted(words.step)}. ${restartCodeSaid(code)}`,
        ...running,
        ...(code === null
          ? []
          : [
              `Once restarted, find that copy with "verdikt run code --task ${shortIdOf(taskId)}", and get it back with "verdikt run work-from".`,
            ]),
        "Nothing was done.",
      ].join("\n"),
      calls,
      lookAgain: waitFor(run.id),
      started: () => ({ runId: run.id }),
      after: async (answers, { waits }) => {
        const told = await moved({ answers, calls, line, at, waits });
        return code === null
          ? told
          : {
              data: { runId: run.id, code },
              text: [
                doneText(line.entry, calls),
                ...running,
                `The code is on ${code.branch}. What the run did before is kept: verdikt run code --task ${shortIdOf(taskId)}`,
              ].join("\n"),
            };
      },
    };
  }
}
