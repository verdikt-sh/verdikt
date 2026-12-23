import {
  toFlowRunWorkflowStep,
  toGetWorkflowPhasesQuery,
  toWorkflowPhases,
} from "@repo/host/rpc/mappers/flow-run-step.mapper";
import { toSubStep } from "@repo/host/rpc/mappers/flow-sub-flow.mapper";
import { expect, it } from "vitest";

it("gives a workflow step its workflow, its args and the prompt it sends", () => {
  expect(
    toFlowRunWorkflowStep({
      kind: "workflow",
      workflow: "ship-deep",
      args: "deep add a button",
      prompt: "Run the workflow ship-deep.",
      transition: "goes-on",
      status: "running",
      round: 0,
    }),
  ).toEqual({
    kind: "workflow",
    workflow: "ship-deep",
    args: "deep add a button",
    prompt: "Run the workflow ship-deep.",
    transition: "goes-on",
    status: "running",
    round: 0,
  });
});

it("names the workflow a step run plays, and none for another step", () => {
  const stepRun = {
    seq: 0,
    stepId: "deep",
    round: 0,
    looped: false,
    earlierSessionIds: [],
    status: "running" as const,
    target: { kind: "session" as const, sessionId: "session-1" },
    item: null,
    kept: false,
    agent: "claude" as const,
    variants: null,
    keepFailure: null,
    lane: null,
    workspace: "shared" as const,
    merge: null,
    join: null,
    resolving: null,
  };

  expect(toSubStep({ ...stepRun, workflow: "ship-deep" }).workflow).toBe(
    "ship-deep",
  );
  expect(toSubStep({ ...stepRun, workflow: null }).workflow).toBeNull();
});

it("asks for the phases of one step run of a run", () => {
  expect(toGetWorkflowPhasesQuery({ runId: "run-1", seq: 2 }).props).toEqual({
    runId: "run-1",
    seq: 2,
  });
});

it("gives each workflow phase its title, its status and its agents", () => {
  expect(
    toWorkflowPhases([
      {
        index: 0,
        title: "Explore",
        status: "done",
        agents: [{ label: "auth", status: "done" }],
      },
      {
        index: 1,
        title: "Verify",
        status: "stopped",
        agents: [
          { label: "tests", status: "stopped" },
          { label: "lint", status: "running" },
        ],
      },
    ]),
  ).toEqual({
    phases: [
      {
        index: 0,
        title: "Explore",
        status: "done",
        agents: [{ label: "auth", status: "done" }],
      },
      {
        index: 1,
        title: "Verify",
        status: "stopped",
        agents: [
          { label: "tests", status: "stopped" },
          { label: "lint", status: "running" },
        ],
      },
    ],
  });
});
