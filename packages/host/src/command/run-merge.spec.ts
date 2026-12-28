import {
  mergeNeed,
  mergeText,
  type OpenMerge,
} from "@repo/host/command/run-merge";
import type { RunMerge, UnmarkedConflict } from "@repo/sdk";
import { describe, expect, it } from "vitest";

const SESSION = "0190a3c2-7b1e-7c00-9000-00000000b001";

const LOGO: UnmarkedConflict = {
  path: "logo.png",
  names: ["logo.png"],
  versions: { before: "changed", lane: "changed" },
  from: { kind: "lane", lane: "one" },
  edited: false,
  chosen: null,
};

function openMerge(merge: Partial<RunMerge>): OpenMerge {
  return {
    stepId: "join",
    runId: "0190a3c2-7b1e-7c00-8000-00000000c001",
    conflict: { seq: 3, lane: "two", leavable: true },
    merge: {
      phase: "held",
      lanes: [
        {
          lane: "two",
          outcome: "conflict",
          paths: ["logo.png", "same.txt"],
          hunks: 1,
          unmarked: [LOGO],
        },
      ],
      next: null,
      failure: null,
      resolve: {
        agent: null,
        model: "sonnet",
        effort: "medium",
        always: false,
      },
      agent: null,
      ...merge,
    },
  };
}

describe("what a merge in conflict waits for", () => {
  it("waits for nobody while an agent resolves it", () => {
    const open = openMerge({ phase: "resolving" });
    expect(mergeNeed(open)).toBeNull();
    expect(mergeText(open)).toContain("An agent resolves it.");
  });

  it("asks for the version of a file git could not combine", () => {
    expect(mergeNeed(openMerge({ failure: "choice" }))).toEqual({
      text: 'Git could not combine logo.png of "two": a version of each has to be chosen.',
      command:
        "verdikt run choose-version join two logo.png <before|lane> --run c001",
    });
  });

  it("sends to the session of the agent that stopped, or leaves the lane out", () => {
    const need = mergeNeed(
      openMerge({
        failure: "markers",
        agent: {
          seq: 4,
          sessionId: SESSION,
          review: false,
          paths: ["same.txt"],
          hunks: 1,
          runsOnce: false,
        },
      }),
    );
    expect(need?.text).toContain("verdikt session screen b001");
    expect(need?.command).toBe("verdikt run leave-out join two --run c001");
  });
});
