import { DocumentAggregate } from "@repo/core/modules/shareable-document/domain/document/document.aggregate";
import { describe, expect, it } from "vitest";

const CREATED = new Date("2026-11-01T10:00:00.000Z");
const GONE = new Date("2026-11-01T11:00:00.000Z");
const BACK = new Date("2026-11-01T12:00:00.000Z");
const FIRST = { orgId: "org-1", owner: "ada" };
const SECOND = { orgId: "org-2", owner: "ada-in-org-2" };

function shared(): DocumentAggregate {
  return DocumentAggregate.create({
    id: "document-1",
    taskId: "task-1",
    path: ".verdikt/tasks/fix/plan.md",
    contentHash: "one",
    size: 3,
    identity: FIRST,
    at: CREATED,
  });
}

describe("DocumentAggregate", () => {
  it("holds the content it was last written with, and no other", () => {
    const document = shared();

    expect(document.holds("one")).toBe(true);
    expect(document.holds("two")).toBe(false);
    expect(document.deletedAt).toBeNull();
  });

  it("holds nothing once removed, so the same content written again brings it back", () => {
    const document = shared();

    document.remove({ identity: SECOND, at: GONE });

    expect(document.holds("one")).toBe(false);
    expect(document).toMatchObject({
      ...SECOND,
      deleted: true,
      deletedAt: GONE,
      createdAt: CREATED,
      updatedAt: GONE,
    });

    document.write(
      { contentHash: "one", size: 3 },
      { identity: FIRST, at: BACK },
    );

    expect(document.holds("one")).toBe(true);
    expect(document).toMatchObject({
      ...FIRST,
      id: "document-1",
      deleted: false,
      deletedAt: null,
      createdAt: CREATED,
      updatedAt: BACK,
    });
  });
});
