import type { ExceptionCode } from "@repo/sdk/exception-codes";

import type { Message } from "~/lib/page-messages";

export type DeviceStorageCode =
  | "DEVICE_STORAGE.NOTHING_COMES_BACK"
  | "DEVICE_STORAGE.NOT_LOADED"
  | "DEVICE_STORAGE.SIZES_NOT_LOADED"
  | "DEVICE_STORAGE.ITEMS_NOT_LOADED"
  | "DEVICE_STORAGE.UNREADABLE"
  | "DEVICE_STORAGE.REST_NOT_LOADED"
  | "DEVICE_STORAGE.PLANNED_NOT_LOADED"
  | "DEVICE_STORAGE.MATCHES_NOT_LOADED"
  | "DEVICE_STORAGE.SUBJECTS_NOT_LOADED"
  | "DEVICE_STORAGE.KINDS_NOT_READ"
  | "DEVICE_STORAGE.RULES_OUT_OF_REACH"
  | "DEVICE_STORAGE.RULES_TOO_OLD"
  | "DEVICE_STORAGE.SERVER_FULL"
  | "DEVICE_STORAGE.WAITS_SERVER_FULL"
  | "DEVICE_STORAGE.LIMIT_NEAR_MAKES_ROOM"
  | "DEVICE_STORAGE.LIMIT_NEAR_STOPS"
  | "DEVICE_STORAGE.LIMIT_MAKES_ROOM"
  | "DEVICE_STORAGE.LIMIT_STUCK"
  | "DEVICE_STORAGE.LIMIT_STOPPED"
  | "DEVICE_STORAGE.REMOVED"
  | "DEVICE_STORAGE.REMOVED_SOME"
  | "DEVICE_STORAGE.RULE_REMOVES"
  | "DEVICE_STORAGE.FREED"
  | "DEVICE_STORAGE.CACHES_CLEARED"
  | "DEVICE_STORAGE.BROUGHT_BACK"
  | "DEVICE_STORAGE.PART_LOST"
  | "DEVICE_STORAGE.NOT_BACK"
  | "DEVICE_STORAGE.SIGNED_OUT"
  | "DEVICE_STORAGE.RULE_REMOVED";

export const DEVICE_STORAGE_MESSAGES = {
  "DEVICE_STORAGE.NOTHING_COMES_BACK": {
    text: "The server can't be reached, so nothing can be brought back now.",
  },
  "DEVICE_STORAGE.NOT_LOADED": {
    text: "Your storage settings could not be loaded.",
  },
  "DEVICE_STORAGE.SIZES_NOT_LOADED": {
    text: "The sizes could not be read.",
  },
  "DEVICE_STORAGE.ITEMS_NOT_LOADED": {
    text: "What is stored could not be read.",
  },
  "DEVICE_STORAGE.UNREADABLE": {
    text: "Your storage choices could not be read",
    detail: "Nothing is removed and nothing more is sent until you reset them.",
  },
  "DEVICE_STORAGE.REST_NOT_LOADED": { text: "The rest could not be read." },
  "DEVICE_STORAGE.PLANNED_NOT_LOADED": {
    text: "What is about to leave could not be read.",
  },
  "DEVICE_STORAGE.MATCHES_NOT_LOADED": {
    text: "What this rule matches could not be read.",
  },
  "DEVICE_STORAGE.SUBJECTS_NOT_LOADED": {
    text: "Your teammates and repositories could not be read.",
  },
  "DEVICE_STORAGE.KINDS_NOT_READ": {
    text: "Not in this list, because they could not be read: {kinds}.",
  },
  "DEVICE_STORAGE.RULES_OUT_OF_REACH": {
    text: "{organisation} cannot be reached now. These are its last known rules. What you choose here applies at once, and what waits is sent later.",
  },
  "DEVICE_STORAGE.RULES_TOO_OLD": {
    text: "The server of {organisation} is too old to set what members send, so the usual rules apply.",
  },
  "DEVICE_STORAGE.SERVER_FULL": {
    text: "What is new waits on {device}: {organisation}'s server is full",
  },
  "DEVICE_STORAGE.WAITS_SERVER_FULL": {
    text: "{waiting}: {organisation}'s server is full",
  },
  "DEVICE_STORAGE.LIMIT_NEAR_MAKES_ROOM": {
    text: "Once it is reached, what can come back is removed, unused the longest first.",
  },
  "DEVICE_STORAGE.LIMIT_NEAR_STOPS": {
    text: "Once it is reached, teammates' documents are no longer kept.",
  },
  "DEVICE_STORAGE.LIMIT_MAKES_ROOM": {
    text: "The next clean-up removes what can come back.",
  },
  "DEVICE_STORAGE.LIMIT_STUCK": {
    text: "What is left is in use or yours to decide, so nothing more is removed by itself. You can add a rule for the files git ignores.",
  },
  "DEVICE_STORAGE.LIMIT_STOPPED": {
    text: "Teammates' documents still open, but are not kept. Your own tasks go on.",
  },
  "DEVICE_STORAGE.REMOVED": { text: "{size} removed from {device}." },
  "DEVICE_STORAGE.REMOVED_SOME": {
    text: "{size} removed from {device}. {items} not removed.",
    detail: "What is in use, always kept or not sent yet stays.",
  },
  "DEVICE_STORAGE.RULE_REMOVES": {
    text: "What this rule matches is leaving {device}.",
  },
  "DEVICE_STORAGE.FREED": { text: "{size} freed up." },
  "DEVICE_STORAGE.CACHES_CLEARED": { text: "Caches cleared." },
  "DEVICE_STORAGE.BROUGHT_BACK": {
    text: "{items} back on {device}. Open the task to continue.",
  },
  "DEVICE_STORAGE.PART_LOST": {
    text: "Some files did not come back",
    detail: "Its server no longer has {files}.",
  },
  "DEVICE_STORAGE.NOT_BACK": {
    text: "{items} did not come back",
    detail: "{why}",
  },
  "DEVICE_STORAGE.SIGNED_OUT": {
    text: "{items} only on the server of {organization}, and you are signed out of it.",
    detail:
      "Sign in again to read {them}. If you were removed from it, {they} can no longer be read.",
  },
  "DEVICE_STORAGE.RULE_REMOVED": { text: "Rule removed.", action: "Undo" },
} as const satisfies Record<DeviceStorageCode, Message>;

type StorageExceptionCode = Extract<
  ExceptionCode,
  `DEVICE_STORAGE.${string}` | `SENDING.${string}` | "STORAGE.NOTHING_PENDING"
>;

export const DEVICE_STORAGE_EXCEPTION_MESSAGES = {
  "STORAGE.NOTHING_PENDING": {
    text: "It is too late to undo: nothing waits to be deleted any more.",
  },
  "SENDING.RULE_CHANGED": {
    text: "Someone changed this setting meanwhile. Check it, then try again.",
  },
  "SENDING.RULE_REFUSED": {
    text: "The server does not accept this for this kind of data.",
  },
  "DEVICE_STORAGE.NOT_AVAILABLE": {
    text: "This version of Verdikt cannot do this yet.",
  },
  "DEVICE_STORAGE.CHOICES_UNREADABLE": {
    text: "Your storage choices could not be read, so nothing was changed.",
    detail: "Reset the default settings to start again from them.",
  },
  "DEVICE_STORAGE.PATTERN_REFUSED": {
    text: "This name or pattern cannot be used.",
    detail: "Give a name such as node_modules, or a path inside a worktree.",
  },
  "DEVICE_STORAGE.RULE_TAKEN": {
    text: "You already have this rule.",
  },
  "DEVICE_STORAGE.RULE_GONE": {
    text: "This rule was removed meanwhile.",
  },
  "DEVICE_STORAGE.REMOVAL_GONE": {
    text: "It is too late to undo: this no longer waits to be removed.",
  },
} as const satisfies Record<StorageExceptionCode, Message>;
