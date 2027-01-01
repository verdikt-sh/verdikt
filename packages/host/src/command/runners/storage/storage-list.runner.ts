import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { storageListText } from "@repo/host/command/device-storage-text";

export class StorageListRunner implements CommandRunner<"storage list"> {
  public async plan({ at }: RunnerInput<"storage list">): Promise<CommandPlan> {
    await at.host.deviceStorage.measure();
    const overview = await at.host.deviceStorage.overview();
    return show(overview, storageListText(overview));
  }
}
