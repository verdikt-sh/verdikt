import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";

export class MemberListRunner implements CommandRunner<"member list"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"member list">): Promise<CommandPlan> {
    const { id: orgId } = await at.names.organization(shared.organization);
    const read = await at.host.server.listMembers({ orgId });
    const ids = read.members.map(({ id }) => id);
    return show(
      read,
      table(read.members, {
        none: "No member.",
        columns: [
          { head: "id", cell: ({ id }) => shortIdOf(id, ids) },
          { head: "name", cell: ({ name }) => name },
          { head: "email", cell: ({ email }) => email },
          { head: "role", cell: ({ role }) => role },
          { head: "devices", cell: ({ deviceCount }) => deviceCount },
          { head: "you", cell: ({ you }) => you },
        ],
      }),
    );
  }
}
