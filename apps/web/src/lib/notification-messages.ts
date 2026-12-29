import type { Message } from "~/lib/page-messages";

export type NotificationCode =
  | "NOTIFICATION.PLACES_NOT_LOADED"
  | "NOTIFICATION.SENT_NOT_LOADED"
  | "NOTIFICATION.TEST_SENT"
  | "NOTIFICATION.TEST_WAITING"
  | "NOTIFICATION.TEST_NOT_SENT"
  | "NOTIFICATION.TOOL_CHANGED"
  | "NOTIFICATION.TOOL_NOT_ADDED"
  | "NOTIFICATION.TOOL_NOT_REMOVED"
  | "NOTIFICATION.TOOL_GONE"
  | "NOTIFICATION.TOOL_NOT_VALID"
  | "NOTIFICATION.TOOL_UNREVIEWED"
  | "NOTIFICATION.TOOL_NOT_TRUSTED"
  | "NOTIFICATION.SEND_INTERRUPTED"
  | "NOTIFICATION.NOT_SENT"
  | "NOTIFICATION.NOT_SENT_BECAUSE"
  | "NOTIFICATION.DEVICE_GOT_IT";

export const NOTIFICATION_MESSAGES = {
  "NOTIFICATION.PLACES_NOT_LOADED": {
    text: "Where your notifications go could not be loaded.",
  },
  "NOTIFICATION.SENT_NOT_LOADED": {
    text: "What was sent to this tool could not be loaded.",
  },
  "NOTIFICATION.TEST_SENT": { text: "Test sent to {tool}" },
  "NOTIFICATION.TEST_WAITING": {
    text: "Test sent to {tool}",
    detail: "Answer it there, then see it under Last sent.",
  },
  "NOTIFICATION.TEST_NOT_SENT": { text: "The test could not be sent" },
  "NOTIFICATION.TOOL_CHANGED": {
    text: "Its file changed, so nothing was trusted. Read the new version, then try again.",
  },
  "NOTIFICATION.TOOL_NOT_ADDED": {
    text: "{tool} was not added",
    detail: "Try again in a moment.",
  },
  "NOTIFICATION.TOOL_NOT_REMOVED": {
    text: "Verdikt still sends notifications to {tool}",
    detail: "Try again in a moment.",
  },
  "NOTIFICATION.TOOL_GONE": {
    text: "Its script is no longer in ~/.verdikt/tools. {device} gets its notifications.",
  },
  "NOTIFICATION.TOOL_NOT_VALID": {
    text: "{problem}. Until you fix it, {device} gets its notifications.",
  },
  "NOTIFICATION.TOOL_UNREVIEWED": {
    text: "Its script changed since you trusted it. Until you review it, {device} gets its notifications.",
  },
  "NOTIFICATION.TOOL_NOT_TRUSTED": {
    text: "You have not trusted its script. Until you review it, {device} gets its notifications.",
  },
  "NOTIFICATION.SEND_INTERRUPTED": {
    text: "Verdikt quit before you answered.",
  },
  "NOTIFICATION.NOT_SENT": { text: "Not sent." },
  "NOTIFICATION.NOT_SENT_BECAUSE": { text: "Not sent: {reason}." },
  "NOTIFICATION.DEVICE_GOT_IT": { text: "{device} got it." },
} as const satisfies Record<NotificationCode, Message>;
