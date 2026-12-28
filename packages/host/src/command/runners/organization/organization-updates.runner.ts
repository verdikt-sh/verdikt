import { breakingText } from "@repo/host/command/breaking-text";
import {
  type CommandPlan,
  type CommandRunner,
  type OutputAt,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";

type Update = OutputAt<"serverUpdate.list">["updates"][number];

function updateText({
  organisation,
  version,
  offered,
  progress,
}: Update): string {
  const name = quoted(organisation);
  if (progress !== null) {
    const why = progress.failure === null ? "" : ` (${progress.failure})`;
    return `${name}: from ${progress.from} to ${progress.to}, ${progress.phase}${why}.`;
  }
  if (offered === null) {
    return `${name}: ${version ?? "version unknown"}, nothing newer.`;
  }
  return [
    `${name}: ${version ?? "version unknown"}, ${offered.version} is out. ${offered.url}`,
    breakingText(offered.breaking),
  ]
    .filter((line) => line !== null)
    .join("\n");
}

export class OrganizationUpdatesRunner implements CommandRunner<"organization updates"> {
  public async plan({
    at,
  }: RunnerInput<"organization updates">): Promise<CommandPlan> {
    const { updates } = await at.host.serverUpdate.list();
    return show(
      updates,
      updates.length === 0
        ? "You administer no organization this device is connected to."
        : updates.map(updateText).join("\n"),
    );
  }
}
