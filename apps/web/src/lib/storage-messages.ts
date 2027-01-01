export type StorageCode =
  | "STORAGE.RUNNING_OUT"
  | "STORAGE.RUNNING_OUT_MARK"
  | "STORAGE.DELETION_WAITS"
  | "STORAGE.DELETION_MAY_TAKE_YOURS"
  | "STORAGE.DELETION_LEAVES_DEVICE"
  | "STORAGE.EVERYONE_TOLD"
  | "STORAGE.CHANGED_MEANWHILE"
  | "STORAGE.APPLIED_OVER_ANOTHER";

export const STORAGE_MESSAGES = {
  "STORAGE.RUNNING_OUT": {
    text: "{organisation} is running out of storage.",
    detail: "Ask an admin of {organisation} to sort it out.",
    action: "Dismiss",
  },
  "STORAGE.RUNNING_OUT_MARK": { text: "Running out of storage" },
  "STORAGE.DELETION_WAITS": {
    text: "The server of {organisation} deletes {what} on {day}.",
  },
  "STORAGE.DELETION_MAY_TAKE_YOURS": {
    text: "{items} of yours, {size}, {verb} kept only there and may be among them. Bring {them} back to keep {them}.",
  },
  "STORAGE.DELETION_LEAVES_DEVICE": { text: "What is on {device} stays." },
  "STORAGE.EVERYONE_TOLD": {
    text: "Every owner and admin got a notification, and every member sees a banner asking them to contact an admin.",
  },
  "STORAGE.CHANGED_MEANWHILE": {
    text: "Someone changed this setting meanwhile.",
  },
  "STORAGE.APPLIED_OVER_ANOTHER": {
    text: "Someone changed this setting meanwhile. Your change was applied over theirs.",
  },
} as const;
