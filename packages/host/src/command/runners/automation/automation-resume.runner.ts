import { AutomationLaunch } from "@repo/host/command/automation-launch";
import { AutomationNames } from "@repo/host/command/automation-names";
import { stopText } from "@repo/host/command/automation-text";
import {
  type CallAbout,
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type PlannedCall,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import type { Automation, TriggerStop } from "@repo/sdk";

const STARTS = ["all", "none"] as const;
const TO_TRUST: ReadonlySet<string> = new Set([
  "tool-changed",
  "tool-untrusted",
]);

function stopOf(automation: Automation): TriggerStop {
  const { name, reading } = automation;
  const word = shellWord(name);
  const stop = reading?.stop ?? null;
  if (stop === null) {
    throw new CommandRefusal({
      code: "COMMAND.NOT_READY",
      message: `${quoted(name)} did not stop, so there is nothing to resume.`,
      help: `verdikt automation show ${word}`,
    });
  }
  if (TO_TRUST.has(stop.reason)) {
    throw new CommandRefusal({
      code: "COMMAND.SCRIPTS_NOT_TRUSTED",
      message: `${quoted(name)} waits for you to read and trust its tool.`,
      help: `verdikt automation approve ${word}`,
    });
  }
  return stop;
}

function callFor(
  automation: Automation,
  { asked, about }: { asked: string | null; about: CallAbout },
): PlannedCall {
  const { id, name } = automation;
  const stop = stopOf(automation);
  const start = STARTS.find((one) => one === asked) ?? null;
  const isBurst = stop.reason === "burst";
  if (isBurst ? start === null : asked !== null) {
    throw mistyped(
      isBurst
        ? "Say whether to start what was found: --start all, or --start none."
        : `${quoted(name)} found no burst of events, so --start says nothing here.`,
      `verdikt automation show ${shellWord(name)}`,
    );
  }
  return start === null
    ? planned("automation.resume", { input: { id }, about })
    : planned("automation.answerBurst", {
        input: { id, burstAt: stop.since, start: { kind: start } },
        about,
      });
}

export class AutomationResumeRunner implements CommandRunner<"automation resume"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"automation resume">): Promise<CommandPlan> {
    const detail = await new AutomationNames(at).detail(words.automation);
    const { automation } = detail;
    const { id, name } = automation;
    const see = `verdikt automation show ${shellWord(name)}`;
    const call = callFor(automation, {
      asked: options.start,
      about: {
        title: name,
        id,
        detail: stopText(automation),
        grants: await new AutomationLaunch(at).grantsOf(detail),
      },
    });
    return {
      kind: "do",
      lookAgain: see,
      calls: [call],
      after: (answers) => {
        const [burst = null] = answers.flatMap((answer) =>
          isAnswerOf("automation.answerBurst", answer) ? [answer.output] : [],
        );
        if (burst?.outcome === "gone") {
          throw new CommandRefusal({
            code: "COMMAND.CHANGED",
            message: `What ${quoted(name)} asked is no longer open. Nothing was done.`,
            help: see,
          });
        }
        const queued = burst?.queued ?? 0;
        return Promise.resolve({
          data: { id, queued },
          text: [
            `Resumed ${quoted(name)}: it looks again now.`,
            ...(queued === 0
              ? []
              : [
                  `${String(queued)} queued: they start one at a time, 20 an hour at most.`,
                ]),
            `See: ${see}`,
          ].join(" "),
        });
      },
    };
  }
}
