import type { UnsentItem } from "@repo/sdk";
import { expect, it } from "vitest";

import {
  firstNotSent,
  notSentGroups,
} from "~/features/not-sent/lib/not-sent-groups";

function item(id: string, about: Partial<UnsentItem> = {}): UnsentItem {
  return {
    id,
    kind: "comment",
    rowId: id,
    taskId: null,
    taskTitle: null,
    title: id,
    path: null,
    threadId: null,
    deleted: false,
    reason: "server-error",
    since: "2026-11-14T10:00:00.000Z",
    nextAttemptAt: null,
    retries: true,
    retryable: true,
    copies: true,
    inside: 0,
    tooLarge: null,
    ...about,
  };
}

const ITEMS = [
  item("loose"),
  item("old", { taskId: "rate", taskTitle: "Limit the rate" }),
  item("recent", {
    taskId: "export",
    taskTitle: "Export",
    since: "2026-11-14T11:00:00.000Z",
  }),
  item("older", {
    taskId: "rate",
    taskTitle: "Limit the rate",
    since: "2026-11-13T10:00:00.000Z",
  }),
  item("new", {
    kind: "task",
    taskId: "new",
    title: "Onboarding",
    since: "2026-11-12T10:00:00.000Z",
  }),
];

function shape(groups: ReturnType<typeof notSentGroups>): unknown {
  return groups.map(({ title, items }) => [title, items.map(({ id }) => id)]);
}

it("groups by task, newest first, and ends with what is outside a task", () => {
  expect(shape(notSentGroups(ITEMS))).toEqual([
    ["Export", ["recent"]],
    ["Limit the rate", ["old", "older"]],
    ["Onboarding", ["new"]],
    ["Outside a task", ["loose"]],
  ]);
});

it("keeps the first changes, and drops the groups past them", () => {
  expect(shape(firstNotSent(notSentGroups(ITEMS), 2))).toEqual([
    ["Export", ["recent"]],
    ["Limit the rate", ["old"]],
  ]);
});
