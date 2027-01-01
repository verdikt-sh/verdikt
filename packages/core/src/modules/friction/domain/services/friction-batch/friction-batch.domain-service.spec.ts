import {
  FRICTIONS_PER_BATCH,
  FrictionBatchDomainService,
} from "@repo/core/modules/friction/domain/services/friction-batch/friction-batch.domain-service";
import { frictionOf } from "@repo/core/test-utils/friction-upload-testing";
import { FRICTIONS_PER_REPORT } from "@repo/server-contract/frictions.contract";
import { describe, expect, it } from "vitest";

const MEMBER = {
  orgId: "0190a3c2-7b1e-7c00-8000-0000000000aa",
  owner: "0190a3c2-7b1e-7c00-8000-0000000000bb",
};

describe("FrictionBatchDomainService", () => {
  const batches = new FrictionBatchDomainService();

  it("sends no more frictions at once than a report of the server takes", () => {
    expect(FRICTIONS_PER_BATCH).toBe(FRICTIONS_PER_REPORT);
  });

  it("keeps only the frictions of that organisation and that member, at most a batch", () => {
    const mine = Array.from({ length: 101 }, (_, index) =>
      frictionOf(index, MEMBER),
    );
    const solo = frictionOf(200, { orgId: null, owner: MEMBER.owner });
    const theirs = frictionOf(201, { ...MEMBER, owner: "someone else" });

    const batch = batches.batchOf({
      frictions: [solo, theirs, ...mine],
      member: MEMBER,
      taskOrgIds: new Map(),
    });

    expect(batch).toEqual(mine.slice(0, 100));
  });

  it("leaves out the friction of a task that is no longer in that organisation", () => {
    const friction = frictionOf(1, MEMBER);
    const batchWhileIn = (orgId: string) =>
      batches.batchOf({
        frictions: [friction],
        member: MEMBER,
        taskOrgIds: new Map([[friction.taskId, orgId]]),
      });

    expect(batchWhileIn(MEMBER.orgId)).toEqual([friction]);
    expect(batchWhileIn("another organisation")).toEqual([]);
  });
});
