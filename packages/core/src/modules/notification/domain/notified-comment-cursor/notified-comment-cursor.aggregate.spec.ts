import { NotifiedCommentCursorAggregate } from "@repo/core/modules/notification/domain/notified-comment-cursor/notified-comment-cursor.aggregate";
import { describe, expect, it } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const AT = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-01T11:00:00.000Z");

describe("NotifiedCommentCursorAggregate", () => {
  it("starts at the synced change the device reached, under the organisation's id", () => {
    const cursor = NotifiedCommentCursorAggregate.start({
      orgId: ORG,
      seq: 40,
      at: AT,
    });

    expect({
      id: cursor.id,
      orgId: cursor.orgId,
      seq: cursor.seq,
      createdAt: cursor.createdAt,
      updatedAt: cursor.updatedAt,
    }).toEqual({ id: ORG, orgId: ORG, seq: 40, createdAt: AT, updatedAt: AT });
  });

  it("counts only a change past it as not notified yet", () => {
    const cursor = NotifiedCommentCursorAggregate.start({
      orgId: ORG,
      seq: 40,
      at: AT,
    });

    expect([39, 40, 41].map((seq) => cursor.isPast(seq))).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("counts a comment past it as news once, whatever its later numbers", () => {
    const cursor = NotifiedCommentCursorAggregate.start({
      orgId: ORG,
      seq: 40,
      at: AT,
    });
    cursor.remember(["told"]);
    cursor.remember(["silenced"]);

    expect(
      [
        { commentId: "told", seq: 41 },
        { commentId: "silenced", seq: 42 },
        { commentId: "behind", seq: 40 },
        { commentId: "new", seq: 43 },
      ].map((comment) => cursor.isNews(comment)),
    ).toEqual([false, false, false, true]);
  });

  it("moves forward and never back", () => {
    const cursor = NotifiedCommentCursorAggregate.start({
      orgId: ORG,
      seq: 40,
      at: AT,
    });

    cursor.advance(12, LATER);
    expect({ seq: cursor.seq, updatedAt: cursor.updatedAt }).toEqual({
      seq: 40,
      updatedAt: AT,
    });

    cursor.advance(45, LATER);
    expect({ seq: cursor.seq, updatedAt: cursor.updatedAt }).toEqual({
      seq: 45,
      updatedAt: LATER,
    });
  });

  it("stays as it was, its last change included, at the number it already holds", () => {
    const cursor = NotifiedCommentCursorAggregate.start({
      orgId: ORG,
      seq: 40,
      at: AT,
    });

    cursor.advance(40, LATER);

    expect([cursor.seq, cursor.updatedAt]).toEqual([40, AT]);
  });

  it("counts from the start again after a server rollback, and still knows what was told", () => {
    const cursor = NotifiedCommentCursorAggregate.start({
      orgId: ORG,
      seq: 40,
      at: AT,
    });
    cursor.remember(["told"]);

    cursor.startOver(LATER);

    expect(cursor.updatedAt).toEqual(LATER);
    expect(cursor.isNews({ commentId: "told", seq: 3 })).toBe(false);
    expect(cursor.isNews({ commentId: "new", seq: 4 })).toBe(true);
  });
});
