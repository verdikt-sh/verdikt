import { PendingEndsVO } from "@repo/core/modules/flow/domain/flow-run/pending-ends/pending-ends.vo";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-19T08:00:00.000Z");

describe("PendingEndsVO", () => {
  it("remembers the first step that failed, and none that succeeded", () => {
    const pending = PendingEndsVO.none()
      .stepEnded(0, "success")
      .stepEnded(1, "failed")
      .stepEnded(2, "failed");

    expect(pending.failed).toBe(1);
    expect(pending.finished).toBeNull();
  });

  it("remembers how the run finished and the steps taken back", () => {
    const pending = PendingEndsVO.none()
      .without(2)
      .runFinished({ status: "success", at: AT });

    expect(pending.finished).toEqual({ status: "success", at: AT });
    expect(pending.takenBack).toEqual([2]);
  });
});
