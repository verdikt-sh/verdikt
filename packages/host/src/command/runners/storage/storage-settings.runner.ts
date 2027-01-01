import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { storageSettingsText } from "@repo/host/command/device-storage-text";
import { shortIdOf } from "@repo/host/command/object-names";

export class StorageSettingsRunner implements CommandRunner<"storage settings"> {
  public async plan({
    at: { host },
  }: RunnerInput<"storage settings">): Promise<CommandPlan> {
    const [choices, { connections }] = await Promise.all([
      host.deviceStorage.choices(),
      host.server.get(),
    ]);
    const names = new Map([
      ["default", "By default"],
      ["personal", "Personal tasks"],
      ...connections.map(
        ({ orgId, organisation }) => [orgId, organisation.name] as const,
      ),
    ]);
    return show(
      choices,
      storageSettingsText(
        choices,
        (scope) => names.get(scope) ?? shortIdOf(scope),
      ),
    );
  }
}
