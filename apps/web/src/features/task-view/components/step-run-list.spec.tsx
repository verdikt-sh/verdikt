import type { StepRun, StepsOfRun, SubFlowRun, TaskRunStep } from "@repo/sdk";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { StepRunList } from "~/features/task-view/components/step-run-list";
import { stepLines } from "~/lib/step-runs";

const TASK_ID = "0190a4c0-0000-7000-8000-0000000000aa";
const NOW = new Date("2026-12-18T11:00:00.000Z");

function itemRun(seq: number, item: string): StepRun {
  return {
    agent: null,
    workflow: null,
    seq,
    stepId: "try",
    round: 0,
    looped: false,
    kept: false,
    status: "running",
    target: { kind: "step", runId: "run-1", seq },
    item: { index: seq, count: 2, label: item },
    lane: null,
    workspace: "shared" as const,
    merge: null,
    join: null,
    resolving: null,
    variants: null,
    keepFailure: null,
    outputs: [],
    answer: null,
    startedAt: "2026-12-18T10:59:00.000Z",
    endedAt: null,
  };
}

function childOf(runId: string, flowName: string): SubFlowRun {
  return {
    runId,
    flowName,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 0,
    stepCount: 1,
    steps: [
      {
        agent: null,
        workflow: null,
        seq: 0,
        stepId: "check",
        round: 0,
        looped: false,
        kept: false,
        status: "running",
        target: { kind: "step", runId, seq: 0 },
        item: null,
        lane: null,
        workspace: "shared" as const,
        merge: null,
        join: null,
        resolving: null,
        variants: null,
        keepFailure: null,
      },
    ],
  };
}

const STEPS: StepsOfRun = {
  startedAt: "2026-12-18T10:15:00.000Z",
  base: null,
  steps: [
    {
      agent: null,
      id: "try",
      does: "/careful",
      next: [{ answer: null, to: null, taken: false }],
      status: "running",
      session: null,
      max: null,
      stepRuns: [itemRun(0, "careful"), itemRun(1, "terse")],
    },
  ],
};

function runStep(stepRun: StepRun, sub: SubFlowRun | null): TaskRunStep {
  const { outputs: _outputs, answer: _answer, ...step } = stepRun;
  const { startedAt: _startedAt, endedAt: _endedAt, ...rest } = step;
  return { ...rest, sub };
}

function renderList(runSteps: readonly TaskRunStep[], steps = STEPS) {
  const rootRoute = createRootRoute({
    component: () => (
      <StepRunList
        taskId={TASK_ID}
        runId="run-1"
        runSteps={runSteps}
        steps={steps}
        lines={stepLines({ run: steps, scripts: [], runSteps })}
        current={0}
        now={NOW}
      />
    ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
}

it("lists the sub-steps of each item of a flow: step under the item's own row", async () => {
  const [careful, terse] = STEPS.steps[0]?.stepRuns ?? [];
  if (careful === undefined || terse === undefined) throw new Error("no items");
  renderList([
    runStep(careful, childOf("child-careful", "careful")),
    runStep(terse, null),
  ]);

  const subSteps = await screen.findByRole("list", {
    name: "Sub-steps of try · careful",
  });
  expect(within(subSteps).getByRole("link", { name: /check/ })).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/runs/child-careful/steps/0`,
  );
  expect(
    screen.queryByRole("list", { name: "Sub-steps of try · terse" }),
  ).not.toBeInTheDocument();
  expect(screen.getByText("flow /careful")).toBeVisible();
});

it("shows a variant that failed in red with its glyph, and leaves the one beside it plain", async () => {
  const listed = {
    skill: null,
    model: null,
    kept: null,
    dir: null,
    documents: null,
    budget: null,
    budgetReached: false,
    failure: null,
    worktree: null,
  };
  const variants = [
    { ...listed, label: "careful", rank: 1, seq: 0, status: "failed" as const },
    { ...listed, label: "terse", rank: 2, seq: 1, status: "success" as const },
  ];
  const steps: StepsOfRun = {
    ...STEPS,
    steps: STEPS.steps.map((step) => ({
      ...step,
      stepRuns: step.stepRuns.map((stepRun) => ({ ...stepRun, variants })),
    })),
  };
  renderList([], steps);

  const failed = await screen.findByRole("link", { name: /careful/u });
  expect(within(failed).getByText("Failed")).toHaveClass("text-destructive");
  expect(within(failed).getByRole("img", { name: "Failed" })).toBeVisible();
  const beside = screen.getByRole("link", { name: /terse/u });
  expect(within(beside).getByText("changes set aside")).not.toHaveClass(
    "text-destructive",
  );
  expect(within(beside).queryByRole("img")).not.toBeInTheDocument();
});
