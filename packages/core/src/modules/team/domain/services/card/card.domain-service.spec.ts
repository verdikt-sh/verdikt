import { CardDomainService } from "@repo/core/modules/team/domain/services/card/card.domain-service";
import { describe, expect, it } from "vitest";

const CREATED = new Date("2026-11-01T09:00:00.000Z");
const FIRST = new Date("2026-11-02T09:00:00.000Z");
const LATER = new Date("2026-11-03T09:00:00.000Z");
const ACTIVITY = {
  flow: null,
  sessions: 2,
  working: 1,
  needsInput: 0,
  failed: 0,
  unread: 0,
};

describe("CardDomainService", () => {
  const cards = new CardDomainService();

  it("counts the documents and the open threads, dates the card by its latest document and carries the activity of its task", () => {
    expect(
      cards.card({
        taskId: "task",
        memberId: "grace",
        title: "Their task",
        createdAt: CREATED,
        documentsUpdatedAt: [FIRST, LATER, FIRST],
        openThreads: [2, 1],
        activity: ACTIVITY,
      }),
    ).toEqual({
      taskId: "task",
      memberId: "grace",
      title: "Their task",
      documents: 3,
      openComments: 3,
      changedAt: LATER,
      activity: ACTIVITY,
    });
  });

  it("dates a task with no document by its creation", () => {
    expect(
      cards.card({
        taskId: "task",
        memberId: "grace",
        title: "Their task",
        createdAt: CREATED,
        documentsUpdatedAt: [],
        openThreads: [],
        activity: null,
      }),
    ).toMatchObject({ documents: 0, openComments: 0, changedAt: CREATED });
  });
});
