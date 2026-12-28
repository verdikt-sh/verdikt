import type {
  CommandOutput,
  CommandPlan,
  CommandRunner,
  ReadingHost,
  RunnerInput,
} from "@repo/host/command/command-plan";
import { shortIdOf } from "@repo/host/command/object-names";
import type { InsightsStorageStatuses } from "@repo/sdk";
import { storageAlertWords } from "@repo/sdk/storage-alert-words";

type StorageStatus = InsightsStorageStatuses["organisations"][number];

function percentText(ratio: number): string {
  return `${String(Math.round(ratio * 100))} %`;
}

function statusText({ runningOut, detail, since }: StorageStatus): string {
  if (!runningOut) {
    return "there is room.";
  }
  if (detail === null) {
    return `it runs out of room${since === null ? "" : ` since ${since}`}. An admin can say why.`;
  }
  return detail
    .map((alert) => {
      const words = storageAlertWords(alert, percentText);
      const when = words.deadline === null ? "" : `, ${words.deadline}`;
      return `${words.title}${when}. ${words.consequence}`;
    })
    .join("\n  ");
}

async function outputOf(
  { organisations }: InsightsStorageStatuses,
  host: ReadingHost,
): Promise<CommandOutput> {
  const { connections } = await host.server.get();
  const names = new Map(
    connections.map(({ orgId, organisation }) => [orgId, organisation.name]),
  );
  return {
    data: { organisations },
    text:
      organisations.length === 0
        ? "Connected to no organization that says how its storage stands."
        : organisations
            .map(
              (status) =>
                `${names.get(status.orgId) ?? shortIdOf(status.orgId)}: ${statusText(status)}`,
            )
            .join("\n"),
  };
}

async function* outputs(
  changes: AsyncIterable<InsightsStorageStatuses>,
  host: ReadingHost,
): AsyncGenerator<CommandOutput> {
  for await (const statuses of changes) {
    yield outputOf(statuses, host);
  }
}

export class StorageStatusRunner implements CommandRunner<"storage status"> {
  public async plan({
    shared,
    at: { host, signal },
  }: RunnerInput<"storage status">): Promise<CommandPlan> {
    const changes = await host.insights.watchStorageStatus(
      { after: 0 },
      { signal },
    );
    if (shared.watch) {
      return { kind: "watch", pieces: outputs(changes, host) };
    }
    for await (const statuses of changes) {
      return { kind: "show", output: await outputOf(statuses, host) };
    }
    return {
      kind: "show",
      output: await outputOf({ organisations: [], next: 0 }, host),
    };
  }
}
