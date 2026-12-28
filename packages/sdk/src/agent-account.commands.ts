import type { agentAccountContract } from "./agent-account.contract.js";
import { AGENT_OPTION } from "./agent-provider.commands.js";
import type { CommandsOf } from "./command-card.js";

export const agentAccountCommands = {
  overview: {
    command: "account list",
    help: "List the agent accounts of this device and who works with each",
    also: ["claude account", "which account", "who am i"],
    effect: "read",
    example: "verdikt account list",
  },
  watchOverview: {
    none: "window",
    because: "Keeps the accounts the page shows up to date.",
  },
  add: {
    command: "account add",
    help: "Add an agent account by signing in to it in the browser",
    also: [
      "second account",
      "another claude account",
      "another codex account",
      "another grok account",
    ],
    options: { agent: AGENT_OPTION },
    takes: ["wait"],
    effect: "act",
    asksWhen: ["leaves-sandbox"],
    question: "sign in, in the browser, to another agent account",
    done: "Opened the sign-in of a new account",
    example: "verdikt account add --wait",
    examples: ["verdikt account add --agent codex"],
  },
  signIn: {
    command: "account sign-in <account>",
    help: "Sign in again to an agent account, in the browser",
    also: ["account signed out", "account login"],
    options: {
      code: {
        value: "code",
        help: "The code the browser showed, for the sign-in that runs",
      },
      cancel: { help: "Give up the sign-in that runs" },
    },
    takes: ["wait"],
    effect: "act",
    asksWhen: ["leaves-sandbox"],
    question: "sign in, in the browser, to the agent account",
    done: "Opened the sign-in of",
    example: "verdikt account sign-in ada@example.com --wait",
  },
  watchSignIn: { partOf: "account sign-in", effect: "read" },
  enterCode: {
    partOf: "account sign-in",
    effect: "act",
    question: "go on with the sign-in to the agent account",
  },
  cancelSignIn: {
    partOf: "account sign-in",
    effect: "act",
    question: "go on with the sign-in to the agent account",
  },
  remove: {
    command: "account remove <account>",
    help: "Sign an agent account out and take it off this device",
    also: ["account logout", "account sign-out"],
    effect: "ask",
    asks: "cannot-undo",
    question: "sign out and remove the agent account",
    done: "Removed",
    example: "verdikt account remove ada@example.com",
  },
  changeFacts: { partOf: "account use", effect: "read" },
  changeSpaceAccount: {
    command: "account use <account> [space]",
    help: "Choose the agent account of Personal or of an organization",
    also: ["switch account", "change account"],
    options: {
      running: {
        value: "keep|restart|each",
        help: "What the sessions that run on another account do",
      },
    },
    takes: ["session"],
    effect: "ask",
    asks: "widens-rights",
    question: "start the sessions on the agent account",
    done: "Changed the account to",
    example: "verdikt account use ada@example.com personal",
    examples: [
      "verdikt account use ada@example.com northwind --running restart",
      "verdikt account use ada@example.com --session 7f3a",
    ],
  },
  chooseForSession: {
    partOf: "account use",
    effect: "ask",
    asks: "answers-for-person",
    question: "choose for a session the agent account",
  },
} as const satisfies CommandsOf<typeof agentAccountContract>;
