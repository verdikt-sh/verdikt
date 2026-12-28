import { archivedRunsOf } from "@repo/host/command/archived-runs";
import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { quoted, table } from "@repo/host/command/command-text";
import { objectNamed, shortIdOf } from "@repo/host/command/object-names";
import { runTable } from "@repo/host/command/runners/automation/automation-runs.runner";
import type { ArchivedAutomation } from "@repo/sdk";

export class AutomationArchivedRunner implements CommandRunner<"automation archived"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"automation archived">): Promise<CommandPlan> {
    const search = options.search ?? "";
    const { automations } = await at.host.automation.archived({
      search: words.automation === null ? search : "",
    });
    return words.automation === null
      ? this.listed(automations, search)
      : this.ofOne(at, {
          search,
          automation: objectNamed(words.automation, {
            kind: "automation",
            list: "verdikt automation archived",
            objects: automations.map((one) => ({
              ...one,
              id: one.automationId,
              title: one.name,
            })),
          }),
        });
  }

  private listed(
    automations: readonly ArchivedAutomation[],
    search: string,
  ): CommandPlan {
    const found = automations.filter(
      ({ runsFound }) => search === "" || runsFound > 0,
    );
    const ids = found.map(({ automationId }) => automationId);
    return show(
      { automations: found },
      table(found, {
        none:
          search === ""
            ? "No run is archived."
            : `No archived run holds ${quoted(search)}.`,
        columns: [
          {
            head: "id",
            cell: ({ automationId }) => shortIdOf(automationId, ids),
          },
          { head: "name", cell: ({ name }) => name },
          {
            head: "runs",
            cell: ({ runs, runsFound }) => (search === "" ? runs : runsFound),
          },
          { head: "last run", cell: ({ lastRunAt }) => lastRunAt },
          { head: "deleted", cell: ({ removed }) => removed },
          { head: "flow", cell: ({ flowName }) => flowName, spare: true },
          { head: "repo", cell: ({ repoName }) => repoName, spare: true },
        ],
      }),
    );
  }

  private async ofOne(
    { host }: RunnerPlace,
    {
      automation: { automationId, name },
      search,
    }: { automation: ArchivedAutomation; search: string },
  ): Promise<CommandPlan> {
    const runs = await archivedRunsOf(host, { automationId, search });
    return show(
      { runs },
      runTable(
        runs.map(({ occurrence }) => occurrence),
        `No archived run of ${quoted(name)}${search === "" ? "" : ` holds ${quoted(search)}`}.`,
      ),
    );
  }
}
