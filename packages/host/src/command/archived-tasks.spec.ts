import { everyArchived } from "@repo/host/command/archived-tasks";
import type { ReadingHost } from "@repo/host/command/command-plan";
import type { ArchivedList, ArchivedTask, Server } from "@repo/sdk";
import { describe, expect, it } from "vitest";

const NORTHWIND_ID = "0190a3c2-7b1e-7c00-8000-0000000000a1";

function archived(
  task: Pick<ArchivedTask, "id" | "title" | "archivedAt">,
): ArchivedTask {
  return {
    ...task,
    flowName: null,
    repoName: "platform",
    sessionCount: 1,
    documentCount: 0,
    onCheckout: false,
  };
}

const MINE = archived({
  id: "0190a3c2-7b1e-7c00-8000-00000000a001",
  title: "Fix the login",
  archivedAt: "2026-12-01T10:00:00.000Z",
});
const NORTHWIND = archived({
  id: "0190a3c2-7b1e-7c00-8000-00000000a002",
  title: "Ship the invoices",
  archivedAt: "2026-12-02T10:00:00.000Z",
});

const ARCHIVED_IN: ReadonlyMap<string | null, ArchivedList> = new Map([
  [
    null,
    {
      tasks: [MINE],
      sessions: [],
      flowConversations: [],
      toolConversations: [],
    },
  ],
  [
    NORTHWIND_ID,
    {
      tasks: [NORTHWIND],
      sessions: [],
      flowConversations: [],
      toolConversations: [],
    },
  ],
]);

const CONNECTED: Pick<Server, "connections"> = {
  connections: [
    {
      orgId: NORTHWIND_ID,
      organisation: { name: "Northwind" },
      server: {
        origin: "https://verdikt.northwind.dev",
        host: "verdikt.northwind.dev",
      },
      account: { email: "ada@northwind.dev", role: "member", name: null },
      link: "reachable",
      incompatibility: null,
      copiesConversations: true,
      deletesConversations: true,
      membersReadInsights: true,
    },
  ],
};

const HOST = {
  task: {
    archived: ({ orgId }: { orgId: string | null }) =>
      Promise.resolve(ARCHIVED_IN.get(orgId)),
  },
  server: { get: () => Promise.resolve({ ...CONNECTED, shown: null }) },
} as unknown as Pick<ReadingHost, "task" | "server">;

describe("the archives the command line reads", () => {
  it("are those of every space it is connected to, each marked with its own, the latest first", async () => {
    const { tasks } = await everyArchived(HOST);

    expect(tasks.map(({ title, orgId }) => [title, orgId])).toEqual([
      ["Ship the invoices", NORTHWIND_ID],
      ["Fix the login", null],
    ]);
  });
});
