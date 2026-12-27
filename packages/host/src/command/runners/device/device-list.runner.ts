import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";

export class DeviceListRunner implements CommandRunner<"device list"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"device list">): Promise<CommandPlan> {
    const { id: orgId } = await at.names.organization(shared.organization);
    const read = await at.host.server.listDevices({ orgId });
    const ids = read.devices.map(({ id }) => id);
    return show(
      read,
      table(read.devices, {
        none: "No device.",
        columns: [
          { head: "id", cell: ({ id }) => shortIdOf(id, ids) },
          { head: "name", cell: ({ name }) => name },
          { head: "version", cell: ({ appVersion }) => appVersion },
          { head: "signed in", cell: ({ signedInAt }) => signedInAt },
          { head: "last active", cell: ({ lastActiveAt }) => lastActiveAt },
          { head: "this one", cell: ({ current }) => current },
        ],
      }),
    );
  }
}
