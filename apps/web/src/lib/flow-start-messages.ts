import type { ExceptionCode } from "@repo/sdk/exception-codes";

import type { Message } from "~/lib/page-messages";

type FlowStartExceptionCode = Extract<ExceptionCode, `FLOW_START.${string}`>;

export const FLOW_START_EXCEPTION_MESSAGES = {
  "FLOW_START.NOT_TRUSTED": {
    text: "A script of this flow is not approved",
    detail: "Start the flow again to read it and approve it.",
  },
  "FLOW_START.SCRIPT_GONE": {
    text: "The task's branch does not have {scripts}",
    detail: "Bring it in from the base branch, then start the flow again.",
  },
  "FLOW_START.SCRIPT_UNREADABLE": {
    text: "Verdikt cannot read {scripts}",
    detail:
      "A script is a regular UTF-8 file of at most 256 KiB, and a file an MCP server runs one of at most 128 MiB. Fix it, then start the flow again.",
  },
  "FLOW_START.AGENT_MISSING": {
    text: "An agent this flow runs is not installed on this device",
    detail: "Install it, then start the flow again.",
  },
  "FLOW_START.MISSING": {
    text: "A command this flow requires is missing",
    detail:
      "Install what is missing where your agents find it, then start the flow again.",
  },
  "FLOW_START.SECRETS": {
    text: "A secret this flow needs cannot be used",
    detail:
      "Add it, or unlock where it is kept, in Settings › Secrets, then start the flow again.",
  },
  "FLOW_START.SIGN_IN": {
    text: "An MCP server this flow uses is not signed in",
    detail: "Sign in to it, then start the flow again.",
  },
  "FLOW_START.NEEDS_OWN_TASK": {
    text: "This flow needs a task of its own",
    detail:
      "This task has another value for a label the flow always sets. Start it in a new task.",
  },
  "FLOW_START.REFUSED": {
    text: "This flow cannot start as it is",
    detail: "Settle what stops it, then start it again.",
  },
} as const satisfies Record<FlowStartExceptionCode, Message>;
