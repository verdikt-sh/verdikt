import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { notificationEventNameSchema } from "@repo/sdk/notification";

const LIST = "verdikt notification list";
const VALUES = new Map([
  ["on", true],
  ["off", false],
]);

export class NotificationSetRunner implements CommandRunner<"notification set"> {
  public plan({
    words,
    options: { tool },
  }: RunnerInput<"notification set">): Promise<CommandPlan> {
    const event = notificationEventNameSchema.safeParse(words.event);
    if (!event.success) {
      throw mistyped(`No notification is named “${words.event}”.`, LIST);
    }
    const isOn = VALUES.get(words.value) ?? null;
    if (isOn === null) {
      throw mistyped(`Write on or off, not “${words.value}”.`, LIST);
    }
    return Promise.resolve({
      kind: "do",
      calls: [
        planned("notification.choose", {
          input: { tool, event: event.data, isOn },
          about: {
            title: `${event.data} ${words.value}`,
            detail: tool === null ? "On this device" : `For ${tool}`,
          },
        }),
      ],
    });
  }
}
