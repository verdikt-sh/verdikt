import type { CommandsOf } from "./command-card.js";
import type { insightsContract } from "./insights.contract.js";

const INSIGHTS_OPTIONS = {
  period: { value: "period", help: "7d, 30d, 90d or 1y" },
  repo: { value: "repo", help: "Only this repo" },
  member: { value: "member", help: "Only this member" },
} as const;

export const insightsCommands = {
  filters: { partOf: "insights overview", effect: "read" },
  frictions: {
    command: "insights frictions",
    help: "List what slowed agents down",
    options: {
      ...INSIGHTS_OPTIONS,
      search: { value: "words", help: "Only the ones with these words" },
    },
    takes: ["organization"],
    effect: "read",
    example: "verdikt insights frictions --period 30d",
  },
  conversations: {
    command: "insights conversations",
    help: "Count the conversations by member and by repo",
    options: INSIGHTS_OPTIONS,
    takes: ["organization"],
    effect: "read",
    example: "verdikt insights conversations --period 30d",
  },
  comments: {
    command: "insights comments",
    help: "Count the comments by member and by document",
    options: INSIGHTS_OPTIONS,
    takes: ["organization"],
    effect: "read",
    example: "verdikt insights comments --period 30d",
  },
  skills: {
    command: "insights skills",
    help: "Count which skills and flows are used, and by whom",
    options: {
      ...INSIGHTS_OPTIONS,
      level: { value: "level", help: "Only the skills of this level" },
      caller: { value: "caller", help: "person, flow or agent" },
    },
    takes: ["organization"],
    effect: "read",
    example: "verdikt insights skills --period 30d",
  },
  overview: {
    command: "insights overview",
    help: "Print the figures of an organization over a period",
    also: ["statistics", "usage", "metrics"],
    options: {
      ...INSIGHTS_OPTIONS,
      filters: { help: "The members and repos you can filter by instead" },
    },
    takes: ["organization"],
    effect: "read",
    example: "verdikt insights overview --period 30d",
  },
  load: {
    command: "insights load",
    help: "Print the load tasks put on the devices",
    options: INSIGHTS_OPTIONS,
    takes: ["organization"],
    effect: "read",
    example: "verdikt insights load --period 7d",
  },
  storage: {
    command: "insights storage",
    help: "Print what the server of an organization stores",
    options: {
      period: { value: "period", help: "7d, 30d, 90d or 1y" },
    },
    takes: ["organization"],
    effect: "read",
    example: "verdikt insights storage",
  },
  previewStoragePolicy: { partOf: "storage keep", effect: "read" },
  setStoragePolicy: {
    command: "storage keep <kind>",
    help: "Choose what the server keeps, it erases what is older",
    also: ["retention", "free some space", "stop keeping"],
    options: {
      days: { value: "days", help: "Erase what is older than this" },
      bytes: { value: "bytes", help: "Erase the oldest beyond this size" },
      forever: { help: "Keep everything" },
      nothing: { help: "Keep none of it from now on, and erase it all" },
    },
    takes: ["organization", "dry-run"],
    effect: "ask",
    asks: "cannot-undo",
    question: "erase from the server what is over the limit of",
    done: "Changed what is kept of",
    example: "verdikt storage keep conversations --days 90 --dry-run",
  },
  watchStorageStatus: {
    command: "storage status",
    help: "Say whether the server of an organization runs out of room",
    also: ["disk full"],
    takes: ["watch"],
    effect: "read",
    example: "verdikt storage status",
  },
} as const satisfies CommandsOf<typeof insightsContract>;
