import { BoardViewDomainService } from "@repo/core/modules/team/domain/services/board-view/board-view.domain-service";
import { describe, expect, it } from "vitest";

const CREATED = "2026-11-01T09:00:00.000Z";
const ARCHIVED = "2026-11-02T09:00:00.000Z";
const EDITED = "2026-11-03T09:00:00.000Z";

const AWAY = {
  isAway: true,
  isLoading: false,
  keptUntil: null,
  isPinned: false,
};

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
            documents: {
              count: 2,
              awayBytes: 12,
              isLoading: false,
              keptUntil: new Date("2026-11-10T09:00:00.000Z"),
              isPinned: false,
            },
            changedAt: new Date(EDITED),
            activity: null,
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
          documents: {
            count: 2,
            awayBytes: 12,
            isLoading: false,
            keptUntil: "2026-11-10T09:00:00.000Z",
            isPinned: false,
          },
          changedAt: EDITED,
          activity: null,
        },
      ],
      removed: ["gone"],
      next: 7,
    });
  });

  it("keeps null for the members of a page that does not carry them", () => {
    expect(
      views.change({ members: null, cards: [], removed: [], next: 7 }),
    ).toEqual({ members: null, cards: [], removed: [], next: 7 });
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
        activity: null,
        documents: [
          {
            id: "plan",
            path: "plan.md",
            kind: "markdown",
            size: 12,
            updatedAt: new Date(EDITED),
            openComments: 0,
            contentHash: "hash-plan",
            title: null,
            excerpt: null,
            keeping: AWAY,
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

  it("gives each document of a member task its kind, a PDF titled by its file name", () => {
    const pdf = {
      id: "spec",
      path: "spec.pdf",
      kind: "pdf" as const,
      size: 2048,
      updatedAt: new Date(EDITED),
      openComments: 0,
      contentHash: "hash-spec",
      title: "spec.pdf",
      excerpt: "",
      keeping: AWAY,
    };
    const view = views.task({
      task: {
        taskId: "task",
        title: "Their task",
        repoName: "verdikt",
        repoRemote: null,
        branch: null,
        state: "off",
        createdAt: new Date(CREATED),
        archivedAt: null,
      },
      member: { id: "grace", name: "Grace" },
      activity: null,
      documents: [pdf],
      next: 1,
    });

    expect(view?.task.archivedAt).toBeNull();
    expect(view?.documents).toEqual([
      {
        id: "spec",
        path: "spec.pdf",
        kind: "pdf",
        size: 2048,
        updatedAt: EDITED,
        openComments: 0,
        title: "spec.pdf",
        excerpt: "",
        keeping: AWAY,
      },
    ]);
  });
});
