import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { audienceName } from "@repo/host/command/task-audience";

const ONLY_IN_JSON: ReadonlySet<string> = new Set(["firstLaunch", "shortcuts"]);

function valueText(value: unknown): string {
  if (typeof value === "boolean") {
    return value ? "on" : "off";
  }
  if (value === null) {
    return "none";
  }
  return typeof value === "string" ? value : JSON.stringify(value);
}

export class PreferenceListRunner implements CommandRunner<"preference list"> {
  public async plan({
    at,
  }: RunnerInput<"preference list">): Promise<CommandPlan> {
    const preferences = await at.host.preference.get();
    const { lastRepo, currentOrganisation } = preferences;
    const { repos } = await at.host.repo.list();
    const shown = {
      ...preferences,
      lastRepo: repos.find(({ id }) => id === lastRepo)?.name ?? lastRepo,
      currentOrganisation:
        currentOrganisation === null
          ? null
          : await audienceName(at.host, currentOrganisation),
    };
    return show(
      preferences,
      table(
        Object.entries(shown).filter(([name]) => !ONLY_IN_JSON.has(name)),
        {
          none: "No setting.",
          columns: [
            { head: "setting", cell: ([name]) => name },
            { head: "value", cell: ([, value]) => valueText(value) },
          ],
        },
      ),
    );
  }
}
