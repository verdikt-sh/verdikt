import type { CommandsOf } from "./command-card.js";
import type { syncContract } from "./sync.contract.js";

export const syncCommands = {
  status: {
    command: "sync status",
    help: "Say whether your tasks are up to date with your organizations",
    also: ["offline", "synced"],
    takes: ["watch"],
    effect: "read",
    example: "verdikt sync status",
  },
  watchStatus: { partOf: "sync status", effect: "read" },
  watchRefusalNotices: { partOf: "sync status", effect: "read" },
  announcement: {
    none: "plumbing",
    because:
      "Counts what a first sync would send, which nothing asks for today",
  },
  disconnect: {
    command: "organization disconnect <organization>",
    help: "Leave an organization on this device: its copies are deleted here",
    also: ["sign out", "log out"],
    effect: "ask",
    asks: "cannot-undo",
    question: "disconnect this device from the organization",
    done: "Disconnected from",
    example: "verdikt organization disconnect northwind",
  },
  listUnsent: {
    command: "sync unsent",
    help: "List the changes your organizations did not receive, and why",
    also: ["not sent", "sync errors"],
    takes: ["organization"],
    effect: "read",
    example: "verdikt sync unsent",
  },
  unsentText: {
    command: "sync show <change>",
    help: "Print the text of a change that was not sent, to keep a copy",
    effect: "read",
    example: "verdikt sync show 7f3a",
  },
  retryUnsent: {
    command: "sync retry [change]",
    help: "Try again to send one change that was not sent, or all of them",
    also: ["send again"],
    takes: ["organization"],
    effect: "act",
    question: "send again what was not sent",
    done: "Trying again",
    example: "verdikt sync retry",
    examples: ["verdikt sync retry 7f3a"],
  },
  dismissUnsent: {
    command: "sync dismiss <change>",
    help: "Forget a change that nothing can send again",
    effect: "ask",
    asks: "cannot-undo",
    question: "forget the change that was not sent",
    done: "Forgot",
    example: "verdikt sync dismiss 7f3a",
  },
  wake: {
    command: "sync now",
    help: "Send and fetch what changed now",
    also: ["refresh"],
    takes: ["organization"],
    effect: "act",
    question: "sync now with the organization",
    done: "Synced",
    example: "verdikt sync now",
  },
} as const satisfies CommandsOf<typeof syncContract>;
