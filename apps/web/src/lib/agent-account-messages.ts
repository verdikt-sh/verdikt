import type { Message } from "~/lib/page-messages";

export type AgentAccountCode =
  | "ACCOUNT.NOT_LOADED"
  | "ACCOUNT.SIGN_IN_FAILED"
  | "ACCOUNT.ALREADY_LISTED"
  | "ACCOUNT.OTHER_SIGNED_IN"
  | "ACCOUNT.LINK_COPIED"
  | "ACCOUNT.SPACE_CHANGED"
  | "ACCOUNT.SESSION_SIGNED_OUT"
  | "ACCOUNT.SESSION_NOT_CHOSEN"
  | "ACCOUNT.SESSION_SIGNING_IN"
  | "ACCOUNT.SESSION_SIGN_IN_FAILED"
  | "ACCOUNT.SESSION_OTHER_SIGNED_IN"
  | "ACCOUNT.SESSION_CHOICE"
  | "ACCOUNT.SESSION_CHOICE_REPLYING";

export const AGENT_ACCOUNT_MESSAGES = {
  "ACCOUNT.NOT_LOADED": { text: "The accounts could not be loaded." },
  "ACCOUNT.SIGN_IN_FAILED": {
    text: "The sign-in didn't finish. Nothing was changed.",
  },
  "ACCOUNT.ALREADY_LISTED": { text: "{email} is already in the list." },
  "ACCOUNT.OTHER_SIGNED_IN": {
    text: "The browser signed in {email} instead.",
  },
  "ACCOUNT.LINK_COPIED": { text: "Link copied" },
  "ACCOUNT.SPACE_CHANGED": {
    text: "{space} now uses {email}",
    detail: "Sessions in a flow switch at their next start.",
  },
  "ACCOUNT.SESSION_SIGNED_OUT": {
    text: "{email} is signed out, so this session didn't start.",
    detail: "Nothing is lost.",
  },
  "ACCOUNT.SESSION_NOT_CHOSEN": {
    text: "{space} has no {agent} account yet, so this session didn't start.",
    detail: "Nothing is lost.",
  },
  "ACCOUNT.SESSION_SIGNING_IN": {
    text: "Finish in your browser. The session starts by itself.",
  },
  "ACCOUNT.SESSION_SIGN_IN_FAILED": { text: "The sign-in didn't finish." },
  "ACCOUNT.SESSION_OTHER_SIGNED_IN": {
    text: "The browser signed in {other}, not {email}.",
  },
  "ACCOUNT.SESSION_CHOICE": {
    text: "Which account for this session?",
    detail: "Switching restarts it.",
  },
  "ACCOUNT.SESSION_CHOICE_REPLYING": {
    text: "Which account for this session?",
    detail: "Switching interrupts its reply.",
  },
} as const satisfies Record<AgentAccountCode, Message>;

export const AGENT_ACCOUNT_EXCEPTION_MESSAGES = {
  "AGENT_ACCOUNT.NOT_FOUND": {
    text: "This account is no longer in the list.",
  },
  "AGENT_ACCOUNT.NOT_OFFERED": {
    text: "Verdikt cannot keep several accounts of this agent.",
  },
  "AGENT_ACCOUNT.OWN": {
    text: "Your terminal uses this account, so it can't be removed from here.",
  },
  "AGENT_ACCOUNT.PLAYS_FLOW_STEP": {
    text: "A flow step is running on this account. Remove it once the step ends.",
  },
  "AGENT_ACCOUNT.SIGN_IN_NOT_RUNNING": {
    text: "This sign-in is over. Start it again.",
  },
  "AGENT_ACCOUNT.SIGN_OUT_FAILED": {
    text: "The account could not be signed out, so it was not removed. Check that its agent is installed, then try again.",
  },
} as const satisfies Record<string, Message>;
