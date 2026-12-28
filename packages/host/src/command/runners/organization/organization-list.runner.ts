import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type { ServerConnection } from "@repo/sdk";

function stateOf({ link, incompatibility }: ServerConnection): string {
  return incompatibility === null
    ? link
    : `the ${incompatibility.outdated} is too old (${incompatibility.version}, needs ${incompatibility.neededVersion})`;
}

function conversationsOf({
  copiesConversations: copies,
  deletesConversations: deletes,
}: ServerConnection): string | null {
  if (copies === null) {
    return null;
  }
  if (!copies) {
    return "not copied";
  }
  return deletes === false ? "copied, never deleted" : "copied";
}

export class OrganizationListRunner implements CommandRunner<"organization list"> {
  public async plan({
    at,
  }: RunnerInput<"organization list">): Promise<CommandPlan> {
    const server = await at.host.server.get();
    const { connections, shown } = server;
    const ids = connections.map(({ orgId }) => orgId);
    return show(
      server,
      table(connections, {
        none: "Connected to no organization. Everything stays on this device.",
        columns: [
          { head: "id", cell: ({ orgId }) => shortIdOf(orgId, ids) },
          {
            head: "organization",
            cell: ({ organisation }) => organisation.name,
          },
          { head: "server", cell: ({ server: { host } }) => host },
          { head: "account", cell: ({ account }) => account.email },
          { head: "role", cell: ({ account }) => account.role },
          { head: "state", cell: stateOf },
          { head: "conversations", cell: conversationsOf },
          { head: "shown", cell: ({ orgId }) => orgId === shown },
        ],
      }),
    );
  }
}
