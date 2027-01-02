import { AutomationLaunch } from "@repo/host/command/automation-launch";
import { AutomationNames } from "@repo/host/command/automation-names";
import { printedDetail } from "@repo/host/command/automation-saved";
import { momentText, pauseText } from "@repo/host/command/automation-text";
import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";

export class AutomationOnRunner implements CommandRunner<"automation on"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"automation on">): Promise<CommandPlan> {
    const detail = await new AutomationNames(at).detail(words.automation);
    const { id, name, runsHere, missingSecrets } = detail.automation;
    if (missingSecrets.length > 0) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_READY",
        message: `${quoted(name)} lacks its secret inputs on this device: ${missingSecrets.join(", ")}. Nothing was done.`,
        help: `verdikt automation change ${shellWord(name)} ${missingSecrets
          .map((secret) => `--input ${secret}=<value>`)
          .join(" ")}`,
      });
    }
    return {
      kind: "do",
      calls: [
        planned("automation.turn", {
          input: { id, enabled: true },
          about: {
            title: name,
            id,
            detail: runsHere
              ? null
              : "It runs on your other computer: this turns it off there.",
            grants: await new AutomationLaunch(at).grantsOf(detail),
          },
        }),
      ],
      after: (answers) => {
        const [turned] = answers.flatMap((answer) =>
          isAnswerOf("automation.turn", answer) ? [answer.output] : [],
        );
        const on = turned?.automation ?? null;
        if (on === null) {
          return Promise.resolve(null);
        }
        const now = on.automation;
        const pause = pauseText(now);
        return Promise.resolve({
          data: { automation: printedDetail(on) },
          text: [
            `Turned on ${quoted(name)} (${shortIdOf(id)}).`,
            ...(pause === null ? [] : [`It is paused: ${pause}`]),
            ...(now.nextRunAt === null
              ? []
              : [
                  `Next run: ${momentText(now.nextRunAt)}, if Verdikt is open.`,
                ]),
            `Undo: verdikt automation off ${shortIdOf(id)}`,
          ].join(" "),
        });
      },
    };
  }
}
