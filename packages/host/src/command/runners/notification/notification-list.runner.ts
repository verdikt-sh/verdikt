import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import {
  notificationEventNameSchema,
  type NotificationEventName,
} from "@repo/sdk/notification";

function onOrOff(isOn: boolean): string {
  return isOn ? "on" : "off";
}

export class NotificationListRunner implements CommandRunner<"notification list"> {
  public async plan({
    at,
  }: RunnerInput<"notification list">): Promise<CommandPlan> {
    const places = await at.host.notification.places();
    return show(
      places,
      table([...notificationEventNameSchema.options], {
        none: "No notification.",
        columns: [
          { head: "notification", cell: (event) => event },
          {
            head: "this device",
            cell: (event) => onOrOff(places.deviceEvents.includes(event)),
          },
          ...places.tools.map(({ name, events }) => ({
            head: name,
            cell: (event: NotificationEventName) =>
              onOrOff(events.includes(event)),
          })),
        ],
      }),
    );
  }
}
