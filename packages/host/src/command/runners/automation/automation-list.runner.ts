import { AutomationNames } from "@repo/host/command/automation-names";
import { printedAutomation } from "@repo/host/command/automation-saved";
import {
  momentText,
  occurrenceText,
  startText,
  stateText,
} from "@repo/host/command/automation-text";
import type {
  CommandOutput,
  CommandPlan,
  CommandRunner,
  RunnerInput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { afterEachChange } from "@repo/host/command/command-watch";
import { shortIdOf } from "@repo/host/command/object-names";

async function listed(at: RunnerPlace): Promise<CommandOutput> {
  const automations = await new AutomationNames(at).every();
  const ids = automations.map(({ id }) => id);
  return {
    data: { automations: automations.map(printedAutomation) },
    text: table(automations, {
      none: "No automation yet. Add one: verdikt automation create <name> <flow> <cron>",
      columns: [
        { head: "id", cell: ({ id }) => shortIdOf(id, ids) },
        { head: "name", cell: ({ name }) => name },
        { head: "state", cell: stateText },
        { head: "flow", cell: ({ flow }) => flow.name },
        { head: "cron", cell: ({ starts }) => startText(starts), whole: true },
        {
          head: "next",
          cell: ({ nextRunAt }) =>
            nextRunAt === null ? null : momentText(nextRunAt),
        },
        {
          head: "last run",
          cell: ({ lastRun }) =>
            lastRun === null ? null : occurrenceText(lastRun),
        },
        { head: "repo", cell: ({ repo }) => repo.name, spare: true },
      ],
    }),
  };
}

export class AutomationListRunner implements CommandRunner<"automation list"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"automation list">): Promise<CommandPlan> {
    const read = (): Promise<CommandOutput> => listed(at);
    if (!shared.watch) {
      return { kind: "show", output: await read() };
    }
    const { host, signal } = at;
    return {
      kind: "watch",
      pieces: afterEachChange({
        changes: [await host.automation.watchChanges(undefined, { signal })],
        read,
      }),
    };
  }
}
