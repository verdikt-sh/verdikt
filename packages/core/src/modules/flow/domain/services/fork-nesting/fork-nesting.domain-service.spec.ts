import {
  type ForkNode,
  ForkNestingDomainService,
} from "@repo/core/modules/flow/domain/services/fork-nesting/fork-nesting.domain-service";
import { describe, expect, it } from "vitest";

const nesting = new ForkNestingDomainService();

function fork(
  [step, workspace, lanes]: [number, ForkNode["workspace"], number | null],
  forks: ForkNode[] = [],
): ForkNode {
  return { stepId: `step-${String(step)}`, step, workspace, lanes, forks };
}

describe("ForkNestingDomainService", () => {
  it("lets a flow fork its items one after the other, and keep up to 6 lane worktrees at once", () => {
    expect(
      nesting.problemsOf([
        fork([1, "own", 6]),
        fork([3, "shared", 20]),
        fork([4, "own", null]),
        fork([5, "own", 2], [fork([6, "own", 2])]),
        fork([7, "shared", 3], [fork([8, "own", 6])]),
      ]),
    ).toEqual([]);
  });

  it("refuses an own step whose items would keep 7 lane worktrees at once, counting the lanes inside each lane", () => {
    expect(
      nesting.problemsOf([
        fork([1, "own", 7]),
        fork([2, "own", 3], [fork([3, "own", 2])]),
        fork([4, "own", 2], [fork([5, "own", 2])]),
      ]),
    ).toEqual([
      expect.objectContaining({
        step: 1,
        reason:
          "Step 2 keeps 7 lane worktrees at once, and a flow keeps at most 6: list fewer items or use workspace: shared.",
      }),
      expect.objectContaining({
        step: 2,
        reason:
          "Step 3 keeps 9 lane worktrees at once, and a flow keeps at most 6: list fewer items or use workspace: shared.",
      }),
    ]);
  });

  it("refuses a shared fork inside the items of a shared fork, and a third level of forks", () => {
    expect(
      nesting.problemsOf([
        fork([1, "shared", 2], [fork([2, "shared", 2])]),
        fork([3, "own", 2], [fork([4, "own", 1], [fork([5, "own", 1])])]),
      ]),
    ).toEqual([
      expect.objectContaining({
        step: 2,
        reason:
          "Step 3 runs shared items inside the shared items of step 2: give one of them workspace: own.",
      }),
      expect.objectContaining({
        step: 5,
        reason:
          "Step 6 forks a third level of items, and a flow forks at most two levels.",
      }),
    ]);
  });

  it("counts the items a referenced list gives once the step starts", () => {
    const own = fork([1, "own", null], [fork([2, "own", 1])]);

    expect(nesting.laneLimitOf(own, 3)).toBeNull();
    expect(nesting.laneLimitOf(own, 4)).toEqual(
      expect.objectContaining({
        step: 1,
        reason:
          "Step 2 keeps 8 lane worktrees at once, and a flow keeps at most 6: list fewer items or use workspace: shared.",
      }),
    );
    expect(nesting.laneLimitOf(fork([1, "shared", null]), 40)).toBeNull();
  });
});
