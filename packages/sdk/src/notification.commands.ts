import type { CommandsOf } from "./command-card.js";
import type { notificationContract } from "./notification.contract.js";

export const notificationCommands = {
  permission: {
    command: "notification status",
    help: "Say whether the system lets Verdikt notify you",
    effect: "read",
    example: "verdikt notification status",
  },
  test: {
    command: "notification test",
    help: "Send yourself a test notification",
    effect: "act",
    question: "send you a test notification",
    done: "Sent a test notification",
    example: "verdikt notification test",
  },
  openSystemSettings: {
    command: "notification open-settings",
    help: "Open the notification settings of the system",
    effect: "act",
    question: "open the notification settings of the system",
    done: "Opened the notification settings",
    example: "verdikt notification open-settings",
  },
} as const satisfies CommandsOf<typeof notificationContract>;
