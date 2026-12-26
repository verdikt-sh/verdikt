import { RunBranchDomainService } from "@repo/core/modules/checkpoint/domain/services/run-branch/run-branch.domain-service";
import { describe, expect, it } from "vitest";

const branches = new RunBranchDomainService();

describe("RunBranchDomainService", () => {
  it.each([
    {
      name: "names it after the branch and the run",
      branch: "demo/ship",
      taken: [],
      expected: "demo/ship-run-2",
    },
    {
      name: "takes the next number when the name is taken, whatever its case",
      branch: "demo/ship",
      taken: ["demo/ship", "Demo/Ship-run-2", "demo/ship-run-3/more"],
      expected: "demo/ship-run-4",
    },
  ])("$name", ({ branch, taken, expected }) => {
    expect(
      branches.next({
        branch,
        number: 2,
        ofRuns: new Set(["demo/ship"]),
        taken,
      }),
    ).toBe(expected);
  });

  it("starts run 3 from the name of run 1, not from the one of run 2", () => {
    expect(
      branches.next({
        branch: "demo/ship-run-2",
        number: 3,
        ofRuns: new Set(["demo/ship", "demo/ship-run-2"]),
        taken: ["demo/ship", "demo/ship-run-2"],
      }),
    ).toBe("demo/ship-run-3");
  });

  it("keeps a name of the user's that only looks like the one of a run", () => {
    expect(
      branches.next({
        branch: "demo/dry-run-1",
        number: 2,
        ofRuns: new Set(["demo/dry-run-1"]),
        taken: ["demo/dry-run-1"],
      }),
    ).toBe("demo/dry-run-1-run-2");
  });
});
