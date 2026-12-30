import { fromCard } from "@repo/host/command/card-runner";
import type { RunnersOf } from "@repo/host/command/command-plan";
import { notificationTested } from "@repo/host/command/notification-text";
import { NotificationListRunner } from "@repo/host/command/runners/notification/notification-list.runner";
import { NotificationSetRunner } from "@repo/host/command/runners/notification/notification-set.runner";
import { NotificationStatusRunner } from "@repo/host/command/runners/notification/notification-status.runner";

export const notificationRunners: RunnersOf<"notification"> = {
  "notification list": new NotificationListRunner(),
  "notification set": new NotificationSetRunner(),
  "notification status": new NotificationStatusRunner(),
  "notification test": fromCard("notification test", {
    after: notificationTested,
  }),
  "notification open-settings": fromCard("notification open-settings"),
};
