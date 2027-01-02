import { AutomationLaunch } from "@repo/host/command/automation-launch";
import { AutomationNames } from "@repo/host/command/automation-names";
import { printedDetail } from "@repo/host/command/automation-saved";
import {
  failureText,
  queuedText,
  stopText,
} from "@repo/host/command/automation-text";
import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import type { Automation } from "@repo/sdk";

function refusalOf(automation: Automation): string | null {
  const { name, starts, enabled, runsHere } = automation;
  if (starts.kind === "schedule") {
    return `${quoted(name)} starts on a schedule, so there is nothing to look at.`;
  }
  if (!enabled || !runsHere) {
    return `${quoted(name)} is off on this device.`;
  }
  const stop = stopText(automation);
  return stop === null ? null : `${quoted(name)} stopped: ${stop}`;
}

function foundText(automation: Automation): string {
  const { name, reading } = automation;
  const stop = stopText(automation);
  const failure = failureText(automation);
  return [
    `Looked for ${quoted(name)}:`,
    stop === null
      ? failure === null
        ? `${queuedText(reading) ?? "nothing is"} queued. See: verdikt automation runs ${shellWord(name)}`
        : `it failed, ${failure}`
      : `it stopped, ${stop}`,
  ].join(" ");
}

export class AutomationLookRunner implements CommandRunner<"automation look"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"automation look">): Promise<CommandPlan> {
    const detail = await new AutomationNames(at).detail(words.automation);
    const { id, name } = detail.automation;
    const refusal = refusalOf(detail.automation);
    if (refusal !== null) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_READY",
        message: refusal,
        help: `verdikt automation show ${shellWord(name)}`,
      });
    }
    return {
      kind: "do",
      lookAgain: `verdikt automation show ${shellWord(name)}`,
      calls: [
        planned("automation.look", {
          input: { id },
          about: {
            title: name,
            id,
            grants: await new AutomationLaunch(at).grantsOf(detail),
          },
        }),
      ],
      after: (answers) => {
        const [looked = null] = answers.flatMap((answer) =>
          isAnswerOf("automation.look", answer)
            ? (answer.output.automation ?? [])
            : [],
        );
        return Promise.resolve(
          looked === null
            ? null
            : {
                data: printedDetail(looked),
                text: foundText(looked.automation),
              },
        );
      },
    };
  }
}
