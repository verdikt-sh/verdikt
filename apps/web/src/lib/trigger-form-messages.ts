import type { Message } from "~/lib/page-messages";

export type TriggerFormCode =
  | "TRIGGER.TRUST_CHANGED"
  | "TRIGGER.TRUST_FAILED"
  | "TRIGGER.TRUST_NOT_PERSONAL"
  | "TRIGGER.TOOL_GONE"
  | "TRIGGER.SCRIPT_NOT_LOADED"
  | "TRIGGER.TOOLS_NOT_LOADED"
  | "TRIGGER.TOOL_BLANK"
  | "TRIGGER.TOOL_MISSING"
  | "TRIGGER.TOOL_BROKEN"
  | "TRIGGER.TOOL_NOT_PERSONAL"
  | "TRIGGER.PEOPLE_BLANK"
  | "TRIGGER.FIELD_GONE";

export const TRIGGER_FORM_MESSAGES = {
  "TRIGGER.TRUST_CHANGED": {
    text: "Its file changed while you read it, so nothing was trusted. This is the new version.",
  },
  "TRIGGER.TRUST_FAILED": {
    text: "This tool could not be trusted. Try again.",
  },
  "TRIGGER.TRUST_NOT_PERSONAL": {
    text: "A tool of a repository cannot start an automation yet.",
  },
  "TRIGGER.TOOL_GONE": { text: "This tool is no longer there." },
  "TRIGGER.SCRIPT_NOT_LOADED": {
    text: "The script could not be read.",
    action: "Try again",
  },
  "TRIGGER.TOOLS_NOT_LOADED": {
    text: "Your tools could not be loaded.",
    action: "Try again",
  },
  "TRIGGER.TOOL_BLANK": { text: "Choose the tool that starts it." },
  "TRIGGER.TOOL_MISSING": {
    text: "{tool} is no longer there, or its header no longer says trigger: true. Choose another tool.",
  },
  "TRIGGER.TOOL_BROKEN": { text: "{tool} cannot run: {problem}" },
  "TRIGGER.TOOL_NOT_PERSONAL": {
    text: "{tool} belongs to a repository, and such a tool cannot start an automation yet. Choose another tool.",
  },
  "TRIGGER.PEOPLE_BLANK": {
    text: "Write the id of one person at least, or choose Only me.",
  },
  "TRIGGER.FIELD_GONE": {
    text: "{tool} no longer gives {field}. Choose something else.",
  },
} as const satisfies Record<TriggerFormCode, Message>;
