import { everyArchived } from "@repo/host/command/archived-tasks";
import type { ReadingHost } from "@repo/host/command/command-plan";
import type { ArchivedTask } from "@repo/sdk";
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

const reads: string[] = [];

const HOST = {
  task: {
    archivedInEverySpace: () => {
      reads.push("archivedInEverySpace");
      return Promise.resolve({
        tasks: [
          { ...MINE, orgId: null },
          { ...NORTHWIND, orgId: NORTHWIND_ID },
        ],
        sessions: [],
        flowConversations: [],
        toolConversations: [],
      });
    },
  },
} as unknown as Pick<ReadingHost, "task">;

describe("the archives the command line reads", () => {
  it("are those of every space, read at once, each marked with its own, the latest first", async () => {
    const { tasks } = await everyArchived(HOST);

    expect(reads).toEqual(["archivedInEverySpace"]);
    expect(tasks.map(({ title, orgId }) => [title, orgId])).toEqual([
      ["Ship the invoices", NORTHWIND_ID],
      ["Fix the login", null],
    ]);
  });
});
