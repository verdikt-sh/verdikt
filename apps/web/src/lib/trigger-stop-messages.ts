import type { Message } from "~/lib/page-messages";

export type TriggerStopCode =
  | "STOP.KEY_REFUSED"
  | "STOP.SECRET_MISSING"
  | "STOP.TOOL_MISSING"
  | "STOP.TOOL_CHANGED"
  | "STOP.TOOL_UNTRUSTED"
  | "STOP.BURST"
  | "STOP.TOO_MANY_RUNS"
  | "STOP.NOT_RESUMED"
  | "FAILURE.OFFLINE"
  | "FAILURE.DOWN"
  | "FAILURE.BROKEN"
  | "MARK.STOPPED"
  | "MARK.STOPPED_ONE"
  | "STOPPED.KEY_REFUSED"
  | "STOPPED.SECRET_MISSING"
  | "STOPPED.TOOL_MISSING"
  | "STOPPED.TOOL_CHANGED"
  | "STOPPED.TOOL_UNTRUSTED"
  | "STOPPED.BURST"
  | "STOPPED.TOO_MANY_RUNS"
  | "BURST.GONE"
  | "BURST.NOT_ANSWERED"
  | "TRIGGER.BROKEN"
  | "TRIGGER.UNKNOWN"
  | "TRIGGER.NOT_LOOKED";

export const TRIGGER_STOP_MESSAGES = {
  "STOP.KEY_REFUSED": {
    text: "The key of {tool} was refused. Nothing new starts until you change it in Settings › Secrets, then resume.",
    action: "Open Secrets",
  },
  "STOP.SECRET_MISSING": {
    text: "{problem} Nothing new starts until {tool} can read what it needs. Fix it in Settings › Secrets, then resume.",
    action: "Open Secrets",
  },
  "STOP.TOOL_MISSING": {
    text: "{tool} is no longer a tool that starts automations. Nothing new starts until you choose another one, or put it back and resume.",
    action: "Choose another tool",
  },
  "STOP.TOOL_CHANGED": {
    text: "{tool} changed since you trusted it. Nothing new starts until you read the change and trust it.",
    action: "Review",
  },
  "STOP.TOOL_UNTRUSTED": {
    text: "You have not trusted {tool} yet. Nothing new starts until you read it and trust it.",
    action: "Review",
  },
  "STOP.BURST": {
    text: "{tool} found {count} new events at once. None was started: they wait for your choice.",
    action: "Choose…",
  },
  "STOP.TOO_MANY_RUNS": {
    text: "20 runs started in one hour. The next ones wait, in case they start each other. Check them, then resume.",
    action: "Resume",
  },
  "STOP.NOT_RESUMED": { text: "{name} could not resume" },
  "FAILURE.OFFLINE": { text: "Offline" },
  "FAILURE.DOWN": { text: "Service down" },
  "FAILURE.BROKEN": { text: "Not working" },
  "MARK.STOPPED": { text: "Stopped: {reason}" },
  "MARK.STOPPED_ONE": { text: "An automation stopped" },
  "STOPPED.KEY_REFUSED": { text: "key refused" },
  "STOPPED.SECRET_MISSING": { text: "secret missing" },
  "STOPPED.TOOL_MISSING": { text: "tool missing" },
  "STOPPED.TOOL_CHANGED": { text: "tool changed" },
  "STOPPED.TOOL_UNTRUSTED": { text: "tool not trusted" },
  "STOPPED.BURST": { text: "{count} new events" },
  "STOPPED.TOO_MANY_RUNS": { text: "too many runs" },
  "BURST.GONE": {
    text: "Nothing changed: these events were already answered",
  },
  "BURST.NOT_ANSWERED": { text: "Your choice was not saved, nothing started" },
  "TRIGGER.BROKEN": {
    text: "{tool} has not worked since {since}: {problem}",
  },
  "TRIGGER.UNKNOWN": {
    text: "Started by something this version of Verdikt does not know",
  },
  "TRIGGER.NOT_LOOKED": { text: "{tool} could not look now" },
} as const satisfies Record<TriggerStopCode, Message>;
