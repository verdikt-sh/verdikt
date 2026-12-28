import { UnsentWriteAggregate } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.aggregate";
import { UnsentWriteMapper } from "@repo/core/modules/sync/mappers/unsent-write.mapper";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-11-14T10:00:00.000Z");

const ROW = {
  org_id: "org-1",
  name: "comment.save",
  row_id: "comment-1",
  owner: "alex",
  revision: 3,
  row_updated_at: AT,
  reason: "timeout",
  attempts: 2,
  first_failed_at: AT,
  next_attempt_at: null,
  shown: true,
  overtaken: false,
  overtaken_args_json: null,
  updated_at: AT,
};

describe("UnsentWriteMapper", () => {
  const mapper = new UnsentWriteMapper();

  it("writes back the row it read", () => {
    const unsent = mapper.toDomain(ROW);

    expect(unsent).toBeInstanceOf(UnsentWriteAggregate);
    expect(unsent.id).toBe("org-1:comment.save:comment-1");
    expect(mapper.toPersistence(unsent)).toEqual(ROW);
  });

  it("keeps what an overtaken write said, under an id of its own", () => {
    const refused = {
      id: "comment-1",
      updatedAt: AT.toISOString(),
      body: "Refused",
    };
    const unsent = mapper.toDomain(ROW).overtakenBy(AT, refused);

    const row = mapper.toPersistence(unsent);
    const read = mapper.toDomain({ ...ROW, ...row });

    expect(read).toEqual(unsent);
    expect(read.id).toBe("org-1:comment.save:comment-1:overtaken");
    expect(read.overtaken).toEqual(refused);
  });

  it("reads a reason a newer version wrote as one it does not understand", () => {
    expect(mapper.toDomain({ ...ROW, reason: "from-later" }).reason).toBe(
      "not-understood",
    );
  });
});
