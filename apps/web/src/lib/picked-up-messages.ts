import type { Message } from "~/lib/page-messages";

export type PickedUpCode =
  | "PICKED_UP.ARCHIVED_NAME"
  | "PICKED_UP.GONE_NAME"
  | "PICKED_UP.ARCHIVED"
  | "PICKED_UP.GONE";

export const PICKED_UP_MESSAGES = {
  "PICKED_UP.ARCHIVED_NAME": { text: "{title}, archived" },
  "PICKED_UP.GONE_NAME": { text: "{title}, removed" },
  "PICKED_UP.ARCHIVED": {
    text: "{memberName} archived this task. Its sessions stay readable, but no new one can start.",
  },
  "PICKED_UP.GONE": {
    text: "{memberName} removed this task. Its sessions stay readable, but no new one can start.",
  },
} as const satisfies Record<PickedUpCode, Message>;
