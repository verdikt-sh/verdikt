import { BoardViewDomainService } from "@repo/core/modules/team/domain/services/board-view/board-view.domain-service";
import { describe, expect, it } from "vitest";

const CREATED = "2026-11-01T09:00:00.000Z";
const ARCHIVED = "2026-11-02T09:00:00.000Z";
const EDITED = "2026-11-03T09:00:00.000Z";

describe("BoardViewDomainService", () => {
  const views = new BoardViewDomainService();

  it("writes the dates of a change of the board as ISO strings, members kept as sent", () => {
    expect(
      views.change({
        members: [{ id: "grace", name: "Grace", you: false }],
        cards: [
          {
            taskId: "task",
            memberId: "grace",
            title: "Their task",
            documents: 2,
            openComments: 1,
            changedAt: new Date(EDITED),
          },
        ],
        removed: ["gone"],
        next: 7,
      }),
    ).toEqual({
      members: [{ id: "grace", name: "Grace", you: false }],
      cards: [
        {
          taskId: "task",
          memberId: "grace",
          title: "Their task",
          documents: 2,
          openComments: 1,
          changedAt: EDITED,
        },
      ],
      removed: ["gone"],
      next: 7,
    });
  });

  it("writes the dates of a member task as ISO strings, an archive included, and keeps null for a task gone", () => {
    expect(
      views.task({
        task: {
          taskId: "task",
          title: "Their task",
          repoName: "verdikt",
          repoRemote: "github.com/verdikt-sh/verdikt",
          branch: null,
          state: "off",
          createdAt: new Date(CREATED),
          archivedAt: new Date(ARCHIVED),
        },
        member: { id: "grace", name: "Grace" },
        documents: [
          {
            id: "plan",
            path: "plan.md",
            size: 12,
            updatedAt: new Date(EDITED),
            openComments: 0,
            contentHash: "hash-plan",
            title: null,
            excerpt: null,
          },
        ],
        next: 3,
      }),
    ).toMatchObject({
      task: { createdAt: CREATED, archivedAt: ARCHIVED },
      documents: [{ updatedAt: EDITED }],
      next: 3,
    });
    expect(views.task(null)).toBeNull();
  });
});
