import type {
  StepRun,
  StepsOfRun,
  StepWithRuns,
  SubFlowRun,
  TaskCost,
  TaskRunStep,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
    earlierSessionIds: [],
    attempts: [],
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
        earlierSessionIds: [],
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
  source: null,
  inputs: [],
  steps: [
    {
      agent: null,
      id: "try",
      kind: "flow",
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

function renderCosts({
  runSteps = [],
  steps = STEPS,
  cost,
}: {
  runSteps?: readonly TaskRunStep[];
  steps?: StepsOfRun;
  cost: TaskCost | null;
}) {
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
        cost={cost}
      />
    ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function renderList(runSteps: readonly TaskRunStep[], steps = STEPS) {
  renderCosts({ runSteps, steps, cost: null });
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

function stepOf(over: Partial<StepWithRuns>): StepWithRuns {
  return {
    agent: null,
    id: "try",
    kind: "script",
    does: "scripts/try.sh",
    next: [],
    status: "success",
    session: null,
    max: null,
    stepRuns: [],
    ...over,
  };
}

function openedBy(name: RegExp): string | null {
  return screen.getByRole("link", { name }).getAttribute("href");
}

it("opens a step from its row: the run that failed, else the last one, and links nothing to a step not reached", async () => {
  const [first, last] = [itemRun(0, "a"), itemRun(1, "b")];
  renderList([], {
    ...STEPS,
    steps: [
      stepOf({
        id: "build",
        status: "failed",
        stepRuns: [
          { ...first, status: "failed" },
          { ...last, status: "success" },
        ],
      }),
      stepOf({
        id: "check",
        stepRuns: [
          { ...first, seq: 2, status: "failed", item: null },
          {
            ...last,
            seq: 3,
            status: "success",
            item: null,
            target: { kind: "session", sessionId: "s-check" },
          },
        ],
      }),
      stepOf({ id: "ship", status: null }),
    ],
  });

  await screen.findByRole("list", { name: "Steps" });
  expect(openedBy(/^1.*build/u)).toBe(`/tasks/${TASK_ID}/runs/run-1/steps/0`);
  expect(openedBy(/^2.*check/u)).toBe(`/tasks/${TASK_ID}/sessions/s-check`);
  expect(screen.queryByRole("link", { name: /ship/u })).not.toBeInTheDocument();
});

it("opens the variant that was kept from the row of its step", async () => {
  const variants = ["careful", "terse"].map((label, index) => ({
    label,
    rank: index + 1,
    status: "success" as const,
    kept: index === 0 ? ("kept" as const) : ("not-kept" as const),
    skill: null,
    model: null,
    dir: null,
    documents: null,
    seq: index,
    budget: null,
    budgetReached: false,
    failure: null,
    worktree: null,
  }));
  renderList([], {
    ...STEPS,
    steps: [
      stepOf({
        stepRuns: variants.map(({ label, seq }) => ({
          ...itemRun(seq, label),
          status: "success" as const,
          variants,
        })),
      }),
    ],
  });

  await screen.findByRole("list", { name: "Steps" });
  expect(openedBy(/^1.*try/u)).toBe(`/tasks/${TASK_ID}/runs/run-1/steps/0`);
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

const ENDED = "Its session ended before the step did (exit code 1).";

function oneStep(over: Partial<StepRun>): StepsOfRun {
  const stepRun = { ...itemRun(0, "careful"), item: null, ...over };
  return {
    ...STEPS,
    steps: STEPS.steps.map((step) => ({
      ...step,
      status: stepRun.status,
      stepRuns: [stepRun],
    })),
  };
}

it("says once, under a failed step, why it could not go on", async () => {
  renderList([], oneStep({ status: "failed", keepFailure: ENDED }));

  expect(await screen.findByText("Failed")).toHaveClass("text-destructive");
  expect(screen.getAllByText(ENDED)).toHaveLength(1);
});

it("no longer gives the reason of a failed step once it is skipped", async () => {
  renderList([], oneStep({ status: "canceled", keepFailure: ENDED }));

  expect(await screen.findByText("try")).toBeVisible();
  expect(screen.queryByText(ENDED)).not.toBeInTheDocument();
});

it("says under a failed sub-step why it could not go on", async () => {
  const steps = oneStep({ status: "waiting" });
  const [stepRun] = steps.steps[0]?.stepRuns ?? [];
  if (stepRun === undefined) throw new Error("no step run");
  const child = childOf("child-careful", "careful");
  renderList(
    [
      runStep(stepRun, {
        ...child,
        status: "waiting",
        stop: { kind: "failed" },
        steps: child.steps.map((sub) => ({
          ...sub,
          status: "failed",
          keepFailure: ENDED,
        })),
      }),
    ],
    steps,
  );

  const subSteps = await screen.findByRole("list", {
    name: "Sub-steps of try",
  });
  expect(within(subSteps).getByText(ENDED)).toBeVisible();
  expect(screen.getAllByText(ENDED)).toHaveLength(1);
});

function amountAt(
  place: { runId?: string; seq: number; attempt?: number },
  usd: number,
): TaskCost["steps"][number] {
  return {
    runId: "run-1",
    attempt: 0,
    ...place,
    amount: { usd, notKnown: [] },
  };
}

function startedBy(
  parentAttempt: number,
  { runId, amount }: TaskCost["steps"][number],
): TaskCost["runs"][number] {
  return {
    runId,
    parent: { runId: "run-1", seq: 0, attempt: parentAttempt },
    amount,
  };
}

function costOf(
  steps: TaskCost["steps"],
  runs: TaskCost["runs"] = [],
): TaskCost {
  return {
    total: { usd: 0, notKnown: [] },
    runs,
    steps,
    sessions: [],
  };
}

function amountsShown(): (string | null)[] {
  return screen.getAllByText(/^\$/).map(({ textContent }) => textContent);
}

function attempt(number: number): StepRun["attempts"][number] {
  return {
    attempt: number,
    status: "failed",
    failure: null,
    exitCode: null,
    signal: null,
    sessionId: `session-${String(number)}`,
    startedAt: "2026-12-18T10:59:00.000Z",
    endedAt: "2026-12-18T10:59:30.000Z",
  };
}

it("says what a step cost, and each of its three attempts", async () => {
  renderCosts({
    steps: {
      ...STEPS,
      steps: [
        stepOf({
          kind: "skill",
          session: "new",
          stepRuns: [
            {
              ...itemRun(0, "a"),
              item: null,
              attempts: [attempt(0), attempt(1), attempt(2)],
            },
          ],
        }),
      ],
    },
    cost: costOf([
      amountAt({ seq: 0, attempt: 0 }, 1),
      amountAt({ seq: 0, attempt: 1 }, 2),
      amountAt({ seq: 0, attempt: 2 }, 4),
    ]),
  });

  await screen.findByText("Attempt 3");
  expect(amountsShown()).toEqual(["$7.00", "$1.00", "$2.00", "$4.00"]);
});

it("counts the flow a step started in that step, and in its own steps", async () => {
  const [careful, terse] = STEPS.steps[0]?.stepRuns ?? [];
  if (careful === undefined || terse === undefined) throw new Error("no items");
  const check = amountAt({ runId: "child-careful", seq: 0 }, 3);
  renderCosts({
    runSteps: [
      runStep(careful, childOf("child-careful", "careful")),
      runStep(terse, null),
    ],
    cost: costOf([check, amountAt({ seq: 1 }, 5)], [startedBy(0, check)]),
  });

  await screen.findByText("check");
  expect(amountsShown()).toEqual(["$8.00", "$3.00", "$3.00", "$5.00"]);
});

it("keeps what a flow that failed cost, once its step started another", async () => {
  const played = {
    ...itemRun(0, "a"),
    item: null,
    attempts: [attempt(0), attempt(1)],
  };
  const failed = amountAt({ runId: "child-failed", seq: 0 }, 24);
  const again = amountAt({ runId: "child-again", seq: 0 }, 6);
  renderCosts({
    runSteps: [runStep(played, childOf("child-again", "careful"))],
    steps: {
      ...STEPS,
      steps: STEPS.steps.map((step) => ({ ...step, stepRuns: [played] })),
    },
    cost: costOf([failed, again], [startedBy(0, failed), startedBy(1, again)]),
  });

  await screen.findByText("Attempt 2");
  expect(amountsShown()).toEqual(["$30.00", "$24.00", "$6.00", "$6.00"]);
});
