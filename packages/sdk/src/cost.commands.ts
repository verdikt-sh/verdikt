import type { CommandsOf } from "./command-card.js";
import type { costContract } from "./cost.contract.js";

export const costCommands = {
  report: {
    command: "cost report",
    help: "Print what the agents cost over a period, grouped as you ask",
    also: [
      "how much did we spend",
      "tokens",
      "price",
      "budget",
      "cost of a client",
    ],
    options: {
      period: { value: "period", help: "7d, 30d, 90d, 1y or all" },
      from: { value: "day", help: "The first day instead, as 2026-12-01" },
      to: { value: "day", help: "The last day, today by default" },
      by: {
        value: "group",
        help: "task, session, work, flow, step, skill, model, agent, member, organization, repo, day, week, month or label:<key>",
      },
      largest: {
        value: "group",
        help: "Name the largest part of each row, by this group",
      },
      only: {
        value: "group=value",
        many: true,
        help: "Only this value of a group, none for what has none",
      },
      filters: {
        help: "The groups and their values you can filter by instead",
      },
    },
    takes: ["organization"],
    effect: "read",
    example: "verdikt cost report --period 30d --by label:client",
    examples: [
      "verdikt cost report --by flow --only label:client=acme --from 2026-12-01",
    ],
  },
  choices: { partOf: "cost report", effect: "read" },
  ofTask: {
    command: "cost show",
    help: "Print what a task cost, in all and by session",
    also: ["cost of a task", "how much did this task cost"],
    takes: ["task", "watch"],
    effect: "read",
    example: "verdikt cost show --task 7f3a",
  },
  watchChanges: { partOf: "cost show", effect: "read" },
} as const satisfies CommandsOf<typeof costContract>;
