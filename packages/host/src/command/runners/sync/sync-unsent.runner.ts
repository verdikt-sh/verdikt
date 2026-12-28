import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { unsentChangesOf } from "@repo/host/command/unsent-changes";

export class SyncUnsentRunner implements CommandRunner<"sync unsent"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"sync unsent">): Promise<CommandPlan> {
    const changes = await unsentChangesOf(at, shared.organization);
    return show(
      { changes: changes.map(({ orgId, item }) => ({ orgId, ...item })) },
      table(changes, {
        none: "Every change was sent, or is on its way.",
        columns: [
          { head: "id", cell: ({ said }) => said ?? null, whole: true },
          { head: "change", cell: ({ item }) => item.kind },
          { head: "title", cell: ({ title }) => title },
          { head: "why", cell: ({ item }) => item.reason },
          { head: "retries", cell: ({ item }) => item.retries },
          { head: "organization", cell: ({ organization }) => organization },
          { head: "since", cell: ({ item }) => item.since, spare: true },
        ],
      }),
    );
  }
}
