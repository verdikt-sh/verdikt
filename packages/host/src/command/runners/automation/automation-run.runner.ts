import { setTimeout as pause } from "node:timers/promises";

import { AutomationLaunch } from "@repo/host/command/automation-launch";
import { AutomationNames } from "@repo/host/command/automation-names";
import { occurrenceText } from "@repo/host/command/automation-text";
import {
  COMMAND_EXIT,
  type CommandExit,
} from "@repo/host/command/command-exit";
import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type { Occurrence } from "@repo/sdk";

const LOOK_AGAIN_MS = 250;
const STARTED_WITHIN_MS = 3000;

const EXITS: Readonly<Partial<Record<Occurrence["status"], CommandExit>>> = {
  done: COMMAND_EXIT.done,
  held: COMMAND_EXIT.personNeeded,
  waiting: COMMAND_EXIT.personNeeded,
  failed: COMMAND_EXIT.refused,
  canceled: COMMAND_EXIT.refused,
  interrupted: COMMAND_EXIT.refused,
  skipped: COMMAND_EXIT.refused,
};

async function followed(
  { host, signal }: RunnerPlace,
  {
    first,
    isOver,
  }: { first: Occurrence; isOver: (now: Occurrence) => boolean },
): Promise<Occurrence> {
  let now = first;
  while (!isOver(now)) {
    await pause(LOOK_AGAIN_MS, null, { signal });
    const { occurrence } = await host.automation.occurrence({ id: first.id });
    now = occurrence ?? now;
  }
  return now;
}

function toldOf(name: string, run: Occurrence): CommandOutput {
  const { task, status, hold } = run;
  const word = shellWord(name);
  const next = [
    ...(task === null
      ? []
      : [`Follow it: verdikt task show ${shortIdOf(task.id)}`]),
    ...(status === "held" && hold?.reason === "scripts"
      ? [`Trust them: verdikt automation approve ${word}`]
      : []),
    ...(status === "skipped" ? [`See: verdikt automation show ${word}`] : []),
    ...(status === "starting" ? [`See: verdikt automation runs ${word}`] : []),
  ];
  return {
    data: run,
    text: [`The run of ${quoted(name)}: ${occurrenceText(run)}.`, ...next].join(
      " ",
    ),
    exit:
      status === "held" || status === "skipped"
        ? (EXITS[status] ?? COMMAND_EXIT.done)
        : COMMAND_EXIT.done,
  };
}

export class AutomationRunRunner implements CommandRunner<"automation run"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"automation run">): Promise<CommandPlan> {
    const detail = await new AutomationNames(at).detail(words.automation);
    const { id, name, flow, repo } = detail.automation;
    return {
      kind: "do",
      lookAgain: `verdikt automation runs ${shellWord(name)}`,
      calls: [
        planned("automation.runNow", {
          input: { id },
          about: {
            title: name,
            id,
            detail: `Flow: ${flow.name}\nRepo: ${repo.name}`,
            grants: await new AutomationLaunch(at).grantsOf(detail),
          },
        }),
      ],
      after: async (answers, { waits }) => {
        const [started] = answers.flatMap((answer) =>
          isAnswerOf("automation.runNow", answer)
            ? (answer.output.occurrence ?? [])
            : [],
        );
        if (started === undefined) {
          return null;
        }
        const until = performance.now() + STARTED_WITHIN_MS;
        const run = await followed(at, {
          first: started,
          isOver: ({ status }) =>
            waits
              ? EXITS[status] !== undefined
              : status !== "starting" || performance.now() > until,
        });
        const told = toldOf(name, run);
        return waits
          ? { ...told, exit: EXITS[run.status] ?? COMMAND_EXIT.done }
          : told;
      },
    };
  }
}
