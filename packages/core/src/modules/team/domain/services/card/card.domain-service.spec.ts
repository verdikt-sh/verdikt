import { CardDomainService } from "@repo/core/modules/team/domain/services/card/card.domain-service";
import { describe, expect, it } from "vitest";

const CREATED = new Date("2026-11-01T09:00:00.000Z");
const FIRST = new Date("2026-11-02T09:00:00.000Z");
const LATER = new Date("2026-11-03T09:00:00.000Z");
const AWAY = {
  count: 3,
  awayBytes: 2048,
  isLoading: true,
  keptUntil: LATER,
  isPinned: false,
};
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

  it("counts the documents, dates the card by its latest document and carries the activity of its task", () => {
    expect(
      cards.card({
        taskId: "task",
        memberId: "grace",
        title: "Their task",
        createdAt: CREATED,
        documentsUpdatedAt: [FIRST, LATER, FIRST],
        documents: AWAY,
        activity: ACTIVITY,
      }),
    ).toEqual({
      taskId: "task",
      memberId: "grace",
      title: "Their task",
      documents: AWAY,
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
        documents: null,
        activity: null,
      }),
    ).toMatchObject({
      documents: { count: 0, awayBytes: 0, isLoading: false },
      changedAt: CREATED,
    });
  });
});
