import { describe, expect, it } from "vitest";

import { StorageBreakdownDomainService } from "./storage-breakdown.domain-service";

const NOW = new Date("2026-12-10T10:00:00.000Z");

function share(
  memberId: string,
  { taskId, bytes }: { taskId: string | null; bytes: number },
) {
  return { memberId, taskId, bytes, count: 1 };
}

describe("StorageBreakdownDomainService", () => {
  it("sorts what is stored by member, repository and state of the task, the heaviest first", () => {
    const sorted = new StorageBreakdownDomainService().sort({
      now: NOW,
      names: new Map([["alex", "Alex"]]),
      tasks: [
        { id: "open", repoName: "shop", archivedAt: null },
        {
          id: "recent",
          repoName: "shop",
          archivedAt: new Date("2026-12-01T10:00:00.000Z"),
        },
        {
          id: "old",
          repoName: "docs",
          archivedAt: new Date("2026-01-01T10:00:00.000Z"),
        },
      ],
      shares: [
        share("alex", { taskId: "open", bytes: 10 }),
        share("alex", { taskId: "recent", bytes: 20 }),
        share("left-1", { taskId: "old", bytes: 40 }),
        share("left-2", { taskId: "gone", bytes: 5 }),
        share("left-2", { taskId: null, bytes: 5 }),
      ],
    });

    expect(sorted).toEqual({
      byMember: [
        { memberId: null, name: null, bytes: 50, count: 3 },
        { memberId: "alex", name: "Alex", bytes: 30, count: 2 },
      ],
      byRepo: [
        { repo: "docs", bytes: 40, count: 1 },
        { repo: "shop", bytes: 30, count: 2 },
        { repo: null, bytes: 10, count: 2 },
      ],
      byTaskState: [
        { state: "archived-over-90-days", bytes: 40, count: 1 },
        { state: "archived-under-90-days", bytes: 20, count: 1 },
        { state: "open", bytes: 10, count: 1 },
        { state: "unknown", bytes: 10, count: 2 },
      ],
    });
  });
});
