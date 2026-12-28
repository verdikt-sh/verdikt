import { describe, expect, it } from "vitest";

import { staysPruned, upsertPruned } from "~/sync/database/pruned-write";

const BEFORE = new Date("2026-12-01T10:00:00.000Z");
const PRUNED_THROUGH = new Date("2026-12-02T10:00:00.000Z");
const AFTER = new Date("2026-12-03T10:00:00.000Z");
const NOW = new Date("2026-12-10T15:42:00.000Z");
const LATER_THAN_NOW = new Date("2026-12-10T15:43:00.000Z");
const ROW = { hash: "a", prunedThrough: PRUNED_THROUGH };

describe("a document saved again after the server deleted it", () => {
  it("stays deleted with the same content, whatever its date", () => {
    expect(staysPruned({ hash: "a", updatedAt: AFTER }, ROW)).toBe(true);
    expect(staysPruned({ hash: "a", updatedAt: BEFORE }, ROW)).toBe(true);
  });

  it("stays deleted with a content no newer than the version deleted", () => {
    expect(staysPruned({ hash: "b", updatedAt: BEFORE }, ROW)).toBe(true);
    expect(staysPruned({ hash: "b", updatedAt: PRUNED_THROUGH }, ROW)).toBe(
      true,
    );
  });

  it("comes back with a new content", () => {
    expect(staysPruned({ hash: "b", updatedAt: AFTER }, ROW)).toBe(false);
  });

  it("is an ordinary save when the server deleted nothing", () => {
    expect(
      staysPruned(
        { hash: "a", updatedAt: BEFORE },
        { hash: "a", prunedThrough: null },
      ),
    ).toBe(false);
  });
});

describe("a write the server accepts and does not keep", () => {
  const key = { id: "comment-1", org_id: "org-1", owner: "member-alex" };
  const comment = (updatedAt: Date, deletedAt: Date | null = null) =>
    ({
      table: "comment",
      key,
      fields: {
        visibility: "organization",
        created_at: BEFORE,
        updated_at: updatedAt,
        deleted_at: deletedAt,
        thread_id: "thread-1",
        body: "Why this?",
        edited_at: null,
        written_with: "Claude",
      },
    }) as const;

  it("is born deleted, without its words, dated so that its device takes it", () => {
    expect(
      upsertPruned(comment(BEFORE), { now: NOW, prunedThrough: null }),
    ).toEqual({
      table: "comment",
      key,
      fields: {
        ...comment(BEFORE).fields,
        body: "",
        written_with: null,
        updated_at: NOW,
        deleted_at: NOW,
        pruned_through: BEFORE,
      },
    });
  });

  it("keeps its own deletion and the newest date the server deleted", () => {
    expect(
      upsertPruned(comment(BEFORE, BEFORE), {
        now: NOW,
        prunedThrough: PRUNED_THROUGH,
      }).fields,
    ).toMatchObject({ deleted_at: BEFORE, pruned_through: PRUNED_THROUGH });
  });

  it("is dated after its device's copy even when that device's clock runs ahead", () => {
    const { fields } = upsertPruned(comment(LATER_THAN_NOW), {
      now: NOW,
      prunedThrough: null,
    });
    expect(fields).toMatchObject({
      updated_at: new Date(LATER_THAN_NOW.getTime() + 1),
      pruned_through: LATER_THAN_NOW,
    });
  });
});
