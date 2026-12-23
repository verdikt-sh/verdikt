import { LaneWorktreeAggregate } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.aggregate";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-21T10:00:00.000Z");
const LATER = new Date("2026-12-21T10:00:05.000Z");

function lane(): LaneWorktreeAggregate {
  return LaneWorktreeAggregate.start({
    state: [],
    parentSeq: 0,
    id: "lane-1",
    taskId: "task-1",
    runId: "run-1",
    seq: 2,
    name: "parts-api",
    path: "/work/fix.lanes/run-1/parts-api",
    at: AT,
  });
}

describe("LaneWorktreeAggregate", () => {
  it("is created, then ready once git added it, and stays ready", () => {
    const created = lane();

    created.ready(LATER);
    created.fail("too late", LATER);

    expect(created.place()).toEqual({
      laneId: "lane-1",
      taskId: "task-1",
      runId: "run-1",
      seq: 2,
      name: "parts-api",
      path: "/work/fix.lanes/run-1/parts-api",
    });
    expect([created.status, created.failure]).toEqual(["ready", null]);
    expect(created.updatedAt).toEqual(LATER);
  });

  it("fails with git's reason while it is being created", () => {
    const created = lane();

    created.fail("fatal: invalid reference", LATER);
    created.ready(LATER);

    expect([created.status, created.failure]).toEqual([
      "failed",
      "fatal: invalid reference",
    ]);
  });
});
