import type { ServerConnection, UnsentItem } from "@repo/sdk";
import { expect, it } from "vitest";

import {
  firstNotSent,
  notSentGroups,
} from "~/features/not-sent/lib/not-sent-groups";

function connection(orgId: string): ServerConnection {
  return {
    orgId,
    organisation: { name: orgId },
    server: { origin: "https://verdikt.example", host: "verdikt.example" },
    account: { email: "alex@northwind.dev", role: "member", name: null },
    link: "reachable",
    incompatibility: null,
    copiesConversations: true,
    deletesConversations: true,
    membersReadInsights: true,
  };
}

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
    ...about,
  };
}

const ORGANISATIONS = [
  {
    connection: connection("northwind"),
    items: [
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
    ],
  },
  {
    connection: connection("contoso"),
    items: [item("new", { kind: "task", taskId: "new", title: "Onboarding" })],
  },
];

function shape(groups: ReturnType<typeof notSentGroups>): unknown {
  return groups.map(({ connection: { orgId }, title, items }) => [
    orgId,
    title,
    items.map(({ id }) => id),
  ]);
}

it("groups by task, newest first, and ends each organisation with what is outside a task", () => {
  expect(shape(notSentGroups(ORGANISATIONS))).toEqual([
    ["northwind", "Export", ["recent"]],
    ["northwind", "Limit the rate", ["old", "older"]],
    ["northwind", "Outside a task", ["loose"]],
    ["contoso", "Onboarding", ["new"]],
  ]);
});

it("keeps the first changes, and drops the groups past them", () => {
  expect(shape(firstNotSent(notSentGroups(ORGANISATIONS), 2))).toEqual([
    ["northwind", "Export", ["recent"]],
    ["northwind", "Limit the rate", ["old"]],
  ]);
});
