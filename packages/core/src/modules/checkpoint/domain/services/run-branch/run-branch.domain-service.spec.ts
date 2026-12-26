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
        kind: "run",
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
        kind: "run",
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
        kind: "run",
        branch: "demo/dry-run-1",
        number: 2,
        ofRuns: new Set(["demo/dry-run-1"]),
        taken: ["demo/dry-run-1"],
      }),
    ).toBe("demo/dry-run-1-run-2");
  });

  it.each([
    {
      name: "names the branch of a restart after the one of its run",
      kind: "restart" as const,
      branch: "demo/ship-run-2",
      taken: ["demo/ship", "demo/ship-run-2"],
      expected: "demo/ship-run-2-restart-1",
    },
    {
      name: "never piles up the endings of a restart and of a run worked on again",
      kind: "back" as const,
      branch: "demo/ship-back-1-restart-1",
      taken: ["demo/ship", "demo/ship-back-1", "demo/ship-back-1-restart-1"],
      expected: "demo/ship-back-2",
    },
    {
      name: "keeps a name of the user's that only looks like the one of a restart",
      kind: "restart" as const,
      branch: "demo/no-restart-3",
      taken: ["demo/no-restart-3"],
      expected: "demo/no-restart-3-restart-1",
    },
    {
      name: "starts a new run from the name before the restarts",
      kind: "run" as const,
      branch: "demo/ship-restart-1",
      taken: ["demo/ship", "demo/ship-restart-1"],
      expected: "demo/ship-run-1",
    },
  ])("$name", ({ kind, branch, taken, expected }) => {
    expect(
      branches.next({
        kind,
        branch,
        number: 1,
        ofRuns: new Set(["demo/ship"]),
        taken,
      }),
    ).toBe(expected);
  });
});
