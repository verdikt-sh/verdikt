import type { Message } from "~/lib/page-messages";

export type FlowCode =
  | "FLOW.FILES_CHANGED_SINCE"
  | "FLOWS.NOT_LOADED"
  | "FLOWS.BASE_REF_MISSING"
  | "FLOWS.PICK_START_BRANCH"
  | "FLOW_START.QUESTION"
  | "FLOW_START.TEST_QUESTION"
  | "FLOW_START.CHANGED_MEANWHILE"
  | "FLOW_STEP.NOT_TRUSTED"
  | "FLOW_START.SIGN_IN_UNAVAILABLE"
  | "FLOW_START.SIGN_IN_NOT_OPENED"
  | "FLOW.CHANGES_NOT_LOADED"
  | "FLOW.NO_CHANGES"
  | "FLOW.CHANGE_UNREADABLE"
  | "FLOW.NO_BASE_REF"
  | "FLOW.NOT_WRITTEN_YET"
  | "FLOW_CONVERSATION.LOST"
  | "FLOW_CONVERSATION.ARCHIVED"
  | "FLOW_CONVERSATION.NOT_ARCHIVED";

export const FLOW_MESSAGES = {
  "FLOW.FILES_CHANGED_SINCE": {
    text: "Some files were left as they are",
    detail: "They changed after Discard listed them, so it did not touch them.",
  },
  "FLOWS.NOT_LOADED": { text: "Your flows could not be loaded." },
  "FLOWS.BASE_REF_MISSING": {
    text: "The main branch of the remote was not found",
    detail: "Verdikt shows the flows of your checkout instead.",
  },
  "FLOWS.PICK_START_BRANCH": { text: "Pick a branch under Start from." },
  "FLOW_START.QUESTION": {
    text: "Each script runs as you, with the network.",
  },
  "FLOW_START.TEST_QUESTION": {
    text: "Run this script?",
    detail:
      "It runs on this device, with your rights, for this test and for the runs of this flow.",
  },
  "FLOW_START.CHANGED_MEANWHILE": {
    text: "A file changed, so nothing started. This is the new version.",
  },
  "FLOW_STEP.NOT_TRUSTED": {
    text: "An MCP server of this step runs something you have not approved.",
  },
  "FLOW_START.SIGN_IN_UNAVAILABLE": {
    text: "Verdikt cannot keep a sign-in on this device",
    detail:
      "Sign-ins are kept where your secrets are: unlock it in Settings › Secrets, then sign in again.",
  },
  "FLOW_START.SIGN_IN_NOT_OPENED": {
    text: "The sign-in page could not be opened",
    detail: "Try again in a moment.",
  },
  "FLOW.CHANGES_NOT_LOADED": {
    text: "What changed in this flow could not be loaded.",
  },
  "FLOW.NO_CHANGES": {
    text: "Only a flow of a repo has changes to compare.",
  },
  "FLOW.CHANGE_UNREADABLE": {
    text: "One version of the flow file does not read: there is no graph to compare.",
  },
  "FLOW.NO_BASE_REF": {
    text: "This repo has no base ref to compare the flow with.",
  },
  "FLOW.NOT_WRITTEN_YET": {
    text: "The first step shows here once it is written.",
  },
  "FLOW_CONVERSATION.LOST": {
    text: "This conversation is no longer on this computer.",
  },
  "FLOW_CONVERSATION.ARCHIVED": {
    text: "Conversation archived",
    detail: "{flow} · {request} · find it in Archived",
    action: "Undo",
  },
  "FLOW_CONVERSATION.NOT_ARCHIVED": {
    text: "Couldn't archive the conversation",
    detail: "{flow} · try again in a moment.",
    action: "Try again",
  },
} as const satisfies Record<FlowCode, Message>;
