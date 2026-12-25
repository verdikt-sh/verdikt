import {
  type MergeAgentState,
  MergePhaseVO,
} from "@repo/core/modules/flow/domain/flow-run/merge-phase/merge-phase.vo";
import type { RunStatus } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { MergeReport } from "@repo/core/modules/flow/domain/flow/merge.types";
import { describe, expect, it } from "vitest";

const MERGED: MergeReport = {
  checked: [{ lane: "api", outcome: "merged", conflict: null }],
  commit: "c9",
  failure: null,
};

const CONFLICT: MergeReport = {
  checked: [
    {
      lane: "docs",
      outcome: "conflict",
      paths: ["docs/api.md"],
      hunks: 2,
      marked: ["docs/api.md"],
      unmarked: [],
      before: "c8",
    },
  ],
  commit: null,
  failure: null,
};

function phaseOf({
  status,
  report,
  agent = null,
}: {
  status: RunStatus;
  report: MergeReport | null;
  agent?: MergeAgentState | null;
}) {
  return new MergePhaseVO({ status, report, agent }).phase();
}

describe("MergePhaseVO", () => {
  it("checks while the step runs with no report, and is done once every lane merged", () => {
    expect(phaseOf({ status: "running", report: null })).toBe("checking");
    expect(phaseOf({ status: "interrupted", report: null })).toBe("checking");
    expect(phaseOf({ status: "success", report: MERGED })).toBe("done");
  });

  it("is held when the merge failed on git, and has no phase once skipped", () => {
    expect(
      phaseOf({
        status: "failed",
        report: { checked: [], commit: null, failure: "git" },
      }),
    ).toBe("held");
    expect(phaseOf({ status: "failed", report: null })).toBe("held");
    expect(phaseOf({ status: "canceled", report: null })).toBeNull();
    expect(phaseOf({ status: "canceled", report: CONFLICT })).toBeNull();
  });

  it("checks again while a merge git failed on is retried, its conflict still told", () => {
    const report: MergeReport = { ...CONFLICT, failure: "git" };

    expect(phaseOf({ status: "failed", report })).toBe("held");
    expect(phaseOf({ status: "running", report })).toBe("checking");
  });

  it("is resolving while the agent works on a conflict or reviews, and merging again between two lanes", () => {
    expect(
      phaseOf({
        status: "running",
        report: CONFLICT,
        agent: { status: "running", chooses: false, held: false },
      }),
    ).toBe("resolving");
    expect(
      phaseOf({
        status: "running",
        report: CONFLICT,
        agent: { status: "waiting", chooses: false, held: false },
      }),
    ).toBe("resolving");
    expect(
      phaseOf({
        status: "running",
        report: MERGED,
        agent: { status: "running", chooses: false, held: false },
      }),
    ).toBe("resolving");
    expect(
      phaseOf({
        status: "running",
        report: CONFLICT,
        agent: { status: "canceled", chooses: false, held: false },
      }),
    ).toBe("merging");
    expect(phaseOf({ status: "running", report: CONFLICT })).toBe("merging");
  });

  it("is held when the agent left markers or its session failed", () => {
    expect(
      phaseOf({
        status: "waiting",
        report: CONFLICT,
        agent: { status: "waiting", chooses: false, held: true },
      }),
    ).toBe("held");
  });

  it("tells each lane how it merged, with the paths and hunks of its conflict", () => {
    expect(
      new MergePhaseVO({
        status: "running",
        report: CONFLICT,
        agent: null,
      }).lanes(),
    ).toStrictEqual([
      {
        lane: "docs",
        outcome: "conflict",
        paths: ["docs/api.md"],
        hunks: 2,
        unmarked: [],
      },
    ]);
    expect(
      new MergePhaseVO({
        status: "success",
        report: {
          checked: [
            { lane: "api", outcome: "merged", conflict: null },
            {
              lane: "docs",
              outcome: "merged",
              conflict: {
                paths: ["docs/api.md"],
                hunks: 1,
                marked: ["docs/api.md"],
                unmarked: [],
              },
            },
            { lane: "web", outcome: "left-out", conflict: null },
          ],
          commit: "c9",
          failure: null,
        },
        agent: null,
      }).lanes(),
    ).toStrictEqual([
      { lane: "api", outcome: "merged", paths: [], hunks: 0, unmarked: [] },
      {
        lane: "docs",
        outcome: "merged",
        paths: ["docs/api.md"],
        hunks: 1,
        unmarked: [],
      },
      { lane: "web", outcome: "left-out", paths: [], hunks: 0, unmarked: [] },
    ]);
    expect(
      new MergePhaseVO({
        status: "running",
        report: null,
        agent: null,
      }).lanes(),
    ).toStrictEqual([]);
  });
});
