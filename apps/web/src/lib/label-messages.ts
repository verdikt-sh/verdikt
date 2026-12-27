import type { ExceptionCode } from "@repo/sdk/exception-codes";

import type { Message } from "~/lib/page-messages";

export type LabelCode =
  | "LABEL.RENAMED"
  | "LABEL.MERGED"
  | "LABEL.HIDDEN"
  | "LABEL.NOT_RENAMED"
  | "LABEL.NOT_HIDDEN"
  | "LABEL.SET_BY_FLOW"
  | "LABEL.SET_BY_FIELD";

export const LABEL_MESSAGES = {
  "LABEL.RENAMED": {
    text: "{from} is now {to}",
    detail: "Changed on {tasks}.",
    action: "Undo",
  },
  "LABEL.MERGED": {
    text: "{from} merged with {to}",
    detail: "Changed on {tasks}.",
    action: "Undo",
  },
  "LABEL.HIDDEN": {
    text: "{from} removed everywhere",
    detail: "Removed from {tasks}.",
    action: "Undo",
  },
  "LABEL.NOT_RENAMED": { text: "The label could not be renamed" },
  "LABEL.NOT_HIDDEN": { text: "The label could not be removed" },
  "LABEL.SET_BY_FLOW": { text: "The flow already sets {key}." },
  "LABEL.SET_BY_FIELD": {
    text: "The flow already sets {key}. Change it in the {field} field.",
  },
} as const satisfies Record<LabelCode, Message>;

export const LABEL_EXCEPTION_MESSAGES = {
  "LABEL.NOT_YOURS": {
    text: "You can't change the labels of this task",
    detail: "Ask its owner, or an owner or admin of the organisation.",
  },
  "LABEL.KEPT": {
    text: "This task already has another value",
    detail: "Only a person replaces it.",
  },
  "LABEL.REFUSED": {
    text: "This label can't be written",
    detail: "Write key or key=value, on one line.",
  },
  "LABEL.NAMES_NOT_YOURS": {
    text: "You can't rename or remove a label for everyone",
    detail: "Ask an owner or an admin of the organisation.",
  },
  "LABEL.KEY_TAKEN": {
    text: "This name is already a label with values",
    detail: "Pick another name.",
  },
  "LABEL.NAMED_SINCE": {
    text: "This label was changed again meanwhile",
    detail: "Rename it again to put it back.",
  },
} as const satisfies Record<Extract<ExceptionCode, `LABEL.${string}`>, Message>;
