import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { movesText } from "@repo/host/command/device-storage-text";

export class StorageMovesRunner implements CommandRunner<"storage moves"> {
  public async plan({
    at,
  }: RunnerInput<"storage moves">): Promise<CommandPlan> {
    const moves = await at.host.deviceStorage.moves();
    return show(moves, movesText(moves));
  }
}
