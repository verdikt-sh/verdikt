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
