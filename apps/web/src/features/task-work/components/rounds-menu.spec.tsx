import type {
  StepRun,
  StepWithRuns,
  StepsOfRun,
  StepScriptRuns,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { RoundsMenu } from "~/features/task-work/components/rounds-menu";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

const host = vi.hoisted(() => ({
  stepsOfRun: vi.fn<(input: { runId: string }) => Promise<StepsOfRun | null>>(),
  scriptRuns: vi.fn<(input: { runId: string }) => Promise<StepScriptRuns>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: { stepsOfRun: host.stepsOfRun },
    script: { runs: host.scriptRuns },
  });
});

function stepRun(
  seq: number,
  more: Partial<StepRun> & { stepId: string; sessionId: string | null },
): StepRun {
  return {
    agent: more.sessionId === null ? null : "claude",
    workflow: null,
    seq,
    stepId: more.stepId,
    round: more.round ?? 0,
    looped: more.looped ?? true,
    earlierSessionIds: [],
    attempts: more.attempts ?? [],
    kept: false,
    variants: null,
    keepFailure: null,
    status: more.status ?? "success",
    target:
      more.sessionId === null
        ? { kind: "step", runId: "run-1", seq }
        : { kind: "session", sessionId: more.sessionId },
    item: null,
    lane: null,
    workspace: "shared",
    merge: null,
    join: null,
    resolving: null,
    outputs: [],
    answer: more.answer ?? null,
    startedAt: "2026-12-18T10:00:00.000Z",
    endedAt:
      more.endedAt === undefined ? "2026-12-18T10:00:30.000Z" : more.endedAt,
  };
}

function row(step: Partial<StepWithRuns> & { id: string }): StepWithRuns {
  return {
    agent: "claude",
    id: step.id,
    does: step.does ?? step.id,
    next: step.next ?? [],
    status: step.status ?? "success",
    session: step.session === undefined ? "new" : step.session,
    max: step.max ?? null,
    stepRuns: step.stepRuns ?? [],
  };
}

const ONCE: StepsOfRun = {
  startedAt: "2026-12-18T10:00:00.000Z",
  source: null,
  steps: [
    row({
      id: "plan",
      stepRuns: [
        stepRun(0, { stepId: "plan", sessionId: "s-plan", looped: false }),
      ],
    }),
  ],
};

const REVIEWED_TWICE: StepsOfRun = {
  startedAt: "2026-12-18T10:00:00.000Z",
  source: null,
  steps: [
    row({
      id: "plan",
      stepRuns: [
        stepRun(0, { stepId: "plan", sessionId: "s-plan", looped: false }),
      ],
    }),
    row({
      id: "review",
      status: "running",
      max: 2,
      stepRuns: [
        stepRun(1, { stepId: "review", sessionId: "s-r1", answer: "rework" }),
        stepRun(2, {
          stepId: "review",
          sessionId: "s-r2",
          round: 1,
          status: "running",
          endedAt: null,
        }),
      ],
    }),
  ],
};

const TESTS_RAN_TWICE: StepsOfRun = {
  startedAt: "2026-12-18T10:00:00.000Z",
  source: null,
  steps: [
    row({
      id: "tests",
      session: null,
      status: "success",
      stepRuns: [
        stepRun(0, { stepId: "tests", sessionId: null, status: "failed" }),
        stepRun(1, { stepId: "tests", sessionId: null, round: 1 }),
      ],
    }),
  ],
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.stepsOfRun.mockReset();
  host.scriptRuns.mockReset();
  host.scriptRuns.mockResolvedValue({ runs: [] });
  return () => {
    vi.unstubAllGlobals();
  };
});

function renderMenu(seq: number, round = 1) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <QueryClientProvider client={queryClient}>
          <RoundsMenu
            taskId={TASK_ID}
            runId="run-1"
            seq={seq}
            round={round}
            attempt={null}
            sessionId={null}
          />
        </QueryClientProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  return {
    pathname: () => router.state.location.pathname,
    search: () => router.state.location.search,
  };
}

async function openMenu(name: RegExp): Promise<void> {
  fireEvent.pointerDown(await screen.findByRole("button", { name }), {
    button: 0,
    ctrlKey: false,
  });
  await screen.findByRole("menu");
}

it("shows no menu for a step played once", async () => {
  host.stepsOfRun.mockResolvedValue(ONCE);
  renderMenu(0, 0);

  await vi.waitFor(() => {
    expect(host.stepsOfRun).toHaveBeenCalledWith({ runId: "run-1" });
  });
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("names the step and its round on the button, and lists the rounds of the step with the shown one checked", async () => {
  host.stepsOfRun.mockResolvedValue(REVIEWED_TWICE);
  renderMenu(2);

  await openMenu(/^review · round 2 of 3/u);

  expect(screen.getByText("Sessions of review")).toBeInTheDocument();
  const rounds = screen.getAllByRole("menuitemradio");
  expect(rounds).toHaveLength(2);
  expect(rounds[0]).toHaveAccessibleName(/^Round 1,\s*rework · /u);
  expect(rounds[1]).toHaveAccessibleName(/Round 2,\s*Working$/u);
  expect(rounds[1]).toBeChecked();
  expect(rounds[0]).not.toBeChecked();
});

it("opens the session of another round when the user picks it", async () => {
  host.stepsOfRun.mockResolvedValue(REVIEWED_TWICE);
  const { pathname } = renderMenu(2);

  await openMenu(/^review · round 2 of 3/u);
  fireEvent.click(screen.getByRole("menuitemradio", { name: /^Round 1/u }));

  await vi.waitFor(() => {
    expect(pathname()).toBe(`/tasks/${TASK_ID}/sessions/s-r1`);
  });
});

it("lists the runs of a script step, and opens the log of the run picked", async () => {
  host.stepsOfRun.mockResolvedValue(TESTS_RAN_TWICE);
  const { pathname } = renderMenu(1);

  await openMenu(/^tests · round 2/u);

  expect(screen.getByText("Runs of tests")).toBeInTheDocument();
  expect(screen.getByRole("menuitemradio", { name: /^Run 2/u })).toBeChecked();
  fireEvent.click(screen.getByRole("menuitemradio", { name: /^Run 1/u }));

  await vi.waitFor(() => {
    expect(pathname()).toBe(`/tasks/${TASK_ID}/runs/run-1/steps/0`);
  });
});

it("names the rounds of a step that kept one session Round 1, Round 2", async () => {
  host.stepsOfRun.mockResolvedValue({
    ...REVIEWED_TWICE,
    steps: REVIEWED_TWICE.steps.map((step) => ({
      ...step,
      session: step.id === "review" ? "reuse" : step.session,
      stepRuns: step.stepRuns.map((each) => ({
        ...each,
        target: { kind: "session" as const, sessionId: "s-plan" },
      })),
    })),
  });
  renderMenu(2);

  await openMenu(/^review · round 2 of 3/u);

  expect(
    screen.getByRole("menuitemradio", { name: /^Round 1,\s*after plan · /u }),
  ).not.toBeChecked();
  expect(
    screen.getByRole("menuitemradio", { name: /Round 2,\s*Working$/u }),
  ).toBeChecked();
});

it("says the other rounds could not be loaded when the host fails to read them", async () => {
  host.stepsOfRun.mockRejectedValue(new Error("down"));
  renderMenu(2);

  expect(
    await screen.findByText("The other runs of this step could not be loaded."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("says nothing when the host fails to read the runs of a step played once, which has no menu", async () => {
  host.stepsOfRun.mockRejectedValue(new Error("down"));
  renderMenu(0, 0);

  await vi.waitFor(() => {
    expect(host.stepsOfRun).toHaveBeenCalledWith({ runId: "run-1" });
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(
    screen.queryByText("The other runs of this step could not be loaded."),
  ).not.toBeInTheDocument();
});

it("opens an earlier attempt of a script from the menu, at its own address", async () => {
  const played = {
    sessionId: null,
    failure: null,
    signal: null,
    startedAt: "2026-12-18T10:00:00.000Z",
    endedAt: "2026-12-18T10:00:02.000Z",
  };
  host.stepsOfRun.mockResolvedValue({
    ...ONCE,
    steps: [
      row({
        id: "check",
        session: null,
        stepRuns: [
          stepRun(0, {
            stepId: "check",
            sessionId: null,
            attempts: [
              { ...played, attempt: 0, status: "failed", exitCode: 1 },
              { ...played, attempt: 1, status: "success", exitCode: 0 },
            ],
          }),
        ],
      }),
    ],
  });
  const { pathname, search } = renderMenu(0, 0);

  await openMenu(/^Run 2/u);
  expect(screen.getByRole("menuitemradio", { name: /^Run 2/u })).toBeChecked();
  fireEvent.click(
    screen.getByRole("menuitemradio", { name: /^Run 1,\s*exit 1/u }),
  );

  await vi.waitFor(() => {
    expect(pathname()).toBe(`/tasks/${TASK_ID}/runs/run-1/steps/0`);
  });
  expect(search()).toEqual({ attempt: 0 });
});
