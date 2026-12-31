import { AutomationNames } from "@repo/host/command/automation-names";
import { printedDetail } from "@repo/host/command/automation-saved";
import {
  failureText,
  momentText,
  nextText,
  occurrenceText,
  pauseText,
  queuedText,
  startText,
  stateText,
  stopText,
} from "@repo/host/command/automation-text";
import type {
  CommandOutput,
  CommandPlan,
  CommandRunner,
  RunnerInput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { details, shellWord } from "@repo/host/command/command-text";
import { afterEachChange } from "@repo/host/command/command-watch";
import { shortIdOf } from "@repo/host/command/object-names";
import type { AutomationDetail } from "@repo/sdk";

function nextOf({ automation }: AutomationDetail): string[] {
  const word = shellWord(automation.name);
  const held = automation.runs.find(({ status }) => status === "held") ?? null;
  if (!automation.runsHere) {
    return [`Run it here instead of there: verdikt automation on ${word}`];
  }
  if (held === null) {
    return [];
  }
  return [
    held.hold?.reason === "scripts"
      ? `Trust its scripts and start it: verdikt automation approve ${word}`
      : `Once it is settled, start it again: verdikt automation run ${word}`,
    `Leave this run: verdikt automation skip ${word}`,
  ];
}

function shown(detail: AutomationDetail): string {
  const { automation, launchText, inputs, secretInputs, agent } = detail;
  const { id, name, flow, repo, starts, reading, lastRun, missingSecrets } =
    automation;
  const lookedAt = reading?.lookedAt ?? null;
  const said = [
    ["needs", pauseText(automation)],
    ["stopped", stopText(automation)],
    ["failing", failureText(automation)],
    ["last look", lookedAt === null ? null : momentText(lookedAt)],
    ["waiting", queuedText(reading)],
  ] as const;
  return [
    details([
      ["automation", shortIdOf(id)],
      ["name", name],
      ["state", stateText(automation)],
      ...said.filter(([, text]) => text !== null),
      ["flow", flow.name],
      ["repo", repo.name],
      starts.kind === "schedule"
        ? ["cron", starts.cron]
        : ["starts on", startText(starts)],
      ...(agent === null
        ? []
        : [["agent", `${agent.id}, ${agent.model}, ${agent.effort}`] as const]),
      ["next", nextText(automation)],
      [
        "last run",
        lastRun === null
          ? null
          : `${momentText(lastRun.namedAt)}, ${occurrenceText(lastRun)}`,
      ],
      ...(launchText === null ? [] : [["text", launchText] as const]),
      ...Object.entries(inputs).map(
        ([input, value]) => [`input ${input}`, value] as const,
      ),
      ...secretInputs.map(
        ({ name: input, kept }) =>
          [
            `input ${input}`,
            kept ? "secret, kept" : "secret, missing",
          ] as const,
      ),
      ...(missingSecrets.length === 0
        ? []
        : [
            [
              "missing",
              missingSecrets
                .map((secret) => `--input ${secret}=<value>`)
                .join(" "),
            ] as const,
          ]),
    ]),
    ...nextOf(detail),
  ].join("\n");
}

async function read(at: RunnerPlace, word: string): Promise<CommandOutput> {
  const detail = await new AutomationNames(at).detail(word);
  return { data: printedDetail(detail), text: shown(detail) };
}

export class AutomationShowRunner implements CommandRunner<"automation show"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"automation show">): Promise<CommandPlan> {
    if (!shared.watch) {
      return { kind: "show", output: await read(at, words.automation) };
    }
    const { id } = await new AutomationNames(at).find(words.automation);
    const { host, signal } = at;
    return {
      kind: "watch",
      pieces: afterEachChange({
        changes: [await host.automation.watchChanges(undefined, { signal })],
        read: () => read(at, id),
      }),
    };
  }
}
