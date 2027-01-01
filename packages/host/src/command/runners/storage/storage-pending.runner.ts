import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { pendingRemovalsText } from "@repo/host/command/device-storage-text";

export class StoragePendingRunner implements CommandRunner<"storage pending"> {
  public async plan({
    at,
  }: RunnerInput<"storage pending">): Promise<CommandPlan> {
    const pending = await at.host.deviceStorage.pendingRemovals();
    return show(pending, pendingRemovalsText(pending));
  }
}
