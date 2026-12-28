import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { permissionText } from "@repo/host/command/notification-text";

export class NotificationStatusRunner implements CommandRunner<"notification status"> {
  public async plan({
    at,
  }: RunnerInput<"notification status">): Promise<CommandPlan> {
    const read = await at.host.notification.permission();
    return show(read, permissionText(read.permission));
  }
}
