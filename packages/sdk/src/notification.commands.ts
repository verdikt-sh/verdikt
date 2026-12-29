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
  places: {
    command: "notification list",
    help: "List what Verdikt notifies you of, on this device and through your tools",
    also: ["notification settings"],
    effect: "read",
    example: "verdikt notification list",
  },
  choose: {
    command: "notification set <event> <value>",
    help: "Turn a notification on or off, on this device or for a tool",
    also: [
      "turn off notifications",
      "turn on notifications",
      "mute notifications",
      "stop notifications",
    ],
    options: {
      tool: {
        value: "tool",
        help: "Change it for a tool that receives notifications",
      },
    },
    effect: "act",
    question: "change the notification",
    done: "Set",
    example: "verdikt notification set comment off",
    examples: [
      "verdikt notification set comment off",
      "verdikt notification set flow-failed on --tool phone/notify",
    ],
  },
  addTool: {
    none: "window",
    because:
      "Trusts a script and lets it answer for the person, who decides it in the window",
  },
  changeTool: {
    none: "window",
    because:
      "Lets a tool answer or prompt for the person, who decides it in the window",
  },
  removeTool: {
    none: "window",
    because: "Goes with adding a tool, which only the window does",
  },
  testTool: {
    none: "window",
    because: "The answer to the test shows on the page of the tool",
  },
  sent: {
    none: "window",
    because:
      "Fills the page of the tool; `tool calls` lists the calls of a tool",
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
