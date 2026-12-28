import { fromCard } from "@repo/host/command/card-runner";
import type { RunnersOf } from "@repo/host/command/command-plan";
import { notificationTested } from "@repo/host/command/notification-text";
import { NotificationStatusRunner } from "@repo/host/command/runners/notification/notification-status.runner";

export const notificationRunners: RunnersOf<"notification"> = {
  "notification status": new NotificationStatusRunner(),
  "notification test": fromCard("notification test", {
    after: notificationTested,
  }),
  "notification open-settings": fromCard("notification open-settings"),
};
