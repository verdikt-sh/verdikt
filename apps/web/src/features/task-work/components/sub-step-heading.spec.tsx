import type { FlowRun } from "@repo/sdk";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import {
  SubStepHeading,
  stepCountOf,
} from "~/features/task-work/components/sub-step-heading";

const PARENT = {
  runId: "run-parent",
  seq: 3,
  flowName: "ship-compare",
  stepId: "final",
  stepIndex: 3,
  stepCount: 4,
};

function finalRun(parent: FlowRun["parent"]): FlowRun {
  return {
    runId: "run-child",
    status: "running",
    flowName: "final",
    source: null,
    steps: [
      {
        kind: "skill",
        id: "open-pr",
        skill: "open-pr",
        version: null,
        args: null,
        prompt: "/open-pr",
        transition: "goes-on",
        status: "success",
        round: 0,
      },
      {
        kind: "skill",
        id: "check",
        skill: "check",
        version: null,
        args: null,
        prompt: "/check",
        transition: "goes-on",
        status: "success",
        round: 0,
      },
      {
        kind: "script",
        id: "tell",
        path: "scripts/slack-post.sh",
        transition: "goes-on",
        status: "running",
        round: 0,
      } as FlowRun["steps"][number],
    ],
    seq: 2,
    stepIndex: 2,
    round: 0,
    missing: [],
    continues: false,
    skipTo: [],
    reruns: [],
    stop: null,
    conflict: null,
    suspension: null,
    answer: null,
    paused: false,
    done: false,
    upcoming: null,
    next: null,
    parent,
  };
}

it("names the parent flow, the flow: step and the sub-step of a sub-step", () => {
  render(<SubStepHeading run={finalRun(PARENT)} />);

  expect(screen.getByText(/^\/ship-compare/)).toHaveTextContent(
    "/ship-compare › final › tell",
  );
});

it("counts the parent's step and the sub-step in the child run", () => {
  expect(stepCountOf(finalRun(PARENT))).toBe("Step 4 of 4 · sub-step 3 of 3");
});

it("names only the flow and counts only its step for a top-level step", () => {
  render(<SubStepHeading run={finalRun(null)} />);

  expect(screen.getByText("/final")).toBeInTheDocument();
  expect(screen.queryByText(/›/)).not.toBeInTheDocument();
  expect(stepCountOf(finalRun(null))).toBe("Step 3 of 3");
});

it("names the open phase of a workflow step after its step, with its place", () => {
  render(
    <SubStepHeading
      run={finalRun(null)}
      phase={{ title: "Verify", index: 2, count: 3 }}
    />,
  );

  expect(screen.getByText(/^\/final/)).toHaveTextContent(
    "/final › tell › Verify",
  );
  expect(screen.getByText("phase 3 of 3")).toBeInTheDocument();
});

it("names the open phase after the sub-step of a sub-step", () => {
  render(
    <SubStepHeading
      run={finalRun(PARENT)}
      phase={{ title: "Verify", index: 0, count: 2 }}
    />,
  );

  expect(screen.getByText(/^\/ship-compare/)).toHaveTextContent(
    "/ship-compare › final › tell › Verify",
  );
  expect(screen.getByText("phase 1 of 2")).toBeInTheDocument();
});
