import {
  ArchiveRunAggregate,
  isArchiveStep,
} from "@repo/core/modules/archive/domain/archive-run/archive-run.aggregate";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-11-15T10:00:00.000Z");
const LATER = new Date("2026-11-15T10:05:00.000Z");

function started(): ArchiveRunAggregate {
  return ArchiveRunAggregate.start({ taskId: "task", repoRoot: null, at: AT });
}

describe("ArchiveRunAggregate", () => {
  it("starts at teardown with no failure, dated at its start", () => {
    const run = started();

    expect([run.taskId, run.repoRoot, run.step, run.failure]).toEqual([
      "task",
      null,
      "teardown",
      null,
    ]);
    expect([run.createdAt, run.updatedAt]).toEqual([AT, AT]);
  });

  it("records the step it reaches and when", () => {
    const run = started();

    run.reach("documents", LATER);

    expect([run.step, run.failure]).toEqual(["documents", null]);
    expect([run.createdAt, run.updatedAt]).toEqual([AT, LATER]);
  });

  it("records why it failed and when, at the step it had reached", () => {
    const run = started();
    run.reach("removal", AT);

    run.fail("locked-by-other", LATER);

    expect([run.step, run.failure]).toEqual(["removal", "locked-by-other"]);
    expect([run.createdAt, run.updatedAt]).toEqual([AT, LATER]);
  });
});

describe("isArchiveStep", () => {
  it.each(["teardown", "documents", "removal"])("knows %s", (step) => {
    expect(isArchiveStep(step)).toBe(true);
  });

  it("refuses a step it does not know", () => {
    expect(isArchiveStep("launch")).toBe(false);
  });
});
