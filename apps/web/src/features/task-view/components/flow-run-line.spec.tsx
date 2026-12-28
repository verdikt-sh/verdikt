import type {
  AutomationList,
  CommentAuthor,
  FlowRun,
  FlowRunStepRead,
  RunAgainView,
  StepsOfRun,
  StepsOfRunRead,
  TaskCostRead,
  StepScriptRuns,
  StepHandled,
  StepRerun,
  SubFlowRun,
  TaskRun,
} from "@repo/sdk";
import type { ShortcutFired } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { automation, occurrence } from "~/__tests__/automations";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { resetStores } from "~/__tests__/resettable-stores";
import { SAME_LABELS } from "~/__tests__/run-again";
import { TooltipProvider } from "~/components/ui/tooltip";
import {
  FlowRunLine,
  type GraphAskProps,
} from "~/features/task-view/components/flow-run-line";

await import("~/features/task-view/components/flow-graph-view");

const TASK_ID = "0190a4c0-0000-7000-8000-0000000000aa";
const NOW = new Date("2026-12-18T11:00:00.000Z");

const host = vi.hoisted(() => ({
  automations: vi.fn<() => Promise<AutomationList>>(),
  taskCost: vi.fn<() => Promise<TaskCostRead>>(),
  stepsOfRun: vi.fn<(input: { runId: string }) => Promise<StepsOfRunRead>>(),
  runs: vi.fn<(input: { runId: string }) => Promise<StepScriptRuns>>(),
  author: vi.fn<() => Promise<CommentAuthor>>(),
  runStep:
    vi.fn<
      (input: { runId: string; seq: number }) => Promise<FlowRunStepRead>
    >(),
  resumeRun: vi.fn<(input: { runId: string }) => Promise<StepRerun>>(),
  pauseRun: vi.fn<(input: { runId: string }) => Promise<StepHandled>>(),
  runAgainView: vi.fn<(input: { runId: string }) => Promise<RunAgainView>>(),
  shortcuts: new Set<(fired: ShortcutFired) => void>(),
}));

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost(
    {
      flow: {
        stepsOfRun: host.stepsOfRun,
        runStep: host.runStep,
        resumeRun: host.resumeRun,
        pauseRun: host.pauseRun,
        runAgainView: host.runAgainView,
      },
      script: { runs: host.runs },
      automation: { list: () => host.automations() },
      server: { get: () => Promise.resolve({ connections: [], shown: null }) },
      cost: { ofTask: host.taskCost },
      comment: { author: host.author },
    },
    {
      onShortcut: (listener: (fired: ShortcutFired) => void) => {
        host.shortcuts.add(listener);
        return () => {
          host.shortcuts.delete(listener);
        };
      },
    },
  );
});

const STEPS: StepsOfRun = {
  startedAt: "2026-12-18T10:15:00.000Z",
  source: { kind: "base", ref: "origin/main", commit: "c0ffee" },
  inputs: [],
  steps: [
    {
      agent: "claude",
      id: "build",
      kind: "skill",
      does: "build",
      next: [{ answer: null, to: "test", taken: true }],
      status: "success",
      session: "new",
      max: null,
      stepRuns: [
        {
          agent: "claude",
          workflow: null,
          seq: 0,
          stepId: "build",
          round: 0,
          looped: false,
          earlierSessionIds: [],
          attempts: [],
          kept: false,
          variants: null,
          keepFailure: null,
          status: "success",
          target: { kind: "session", sessionId: "s-build" },
          item: null,
          lane: null,
          workspace: "shared",
          merge: null,
          join: null,
          resolving: null,
          outputs: [],
          answer: null,
          startedAt: "2026-12-18T10:15:00.000Z",
          endedAt: "2026-12-18T10:20:00.000Z",
        },
      ],
    },
    {
      agent: null,
      id: "test",
      kind: "script",
      does: "scripts/test.sh",
      next: [
        { answer: "pass", to: "ship", taken: false },
        { answer: "fail", to: "test", taken: true },
      ],
      status: "running",
      session: null,
      max: 2,
      stepRuns: [
        {
          agent: null,
          workflow: null,
          seq: 1,
          stepId: "test",
          round: 0,
          looped: true,
          earlierSessionIds: [],
          attempts: [],
          kept: false,
          variants: null,
          keepFailure: null,
          status: "failed",
          target: { kind: "step", runId: "run-1", seq: 1 },
          item: null,
          lane: null,
          workspace: "shared",
          merge: null,
          join: null,
          resolving: null,
          outputs: [],
          answer: "fail",
          startedAt: "2026-12-18T10:20:00.000Z",
          endedAt: "2026-12-18T10:21:00.000Z",
        },
        {
          agent: null,
          workflow: null,
          seq: 2,
          stepId: "test",
          round: 1,
          looped: true,
          earlierSessionIds: [],
          attempts: [],
          kept: false,
          variants: null,
          keepFailure: null,
          status: "running",
          target: { kind: "step", runId: "run-1", seq: 2 },
          item: null,
          lane: null,
          workspace: "shared",
          merge: null,
          join: null,
          resolving: null,
          outputs: [],
          answer: null,
          startedAt: "2026-12-18T10:59:00.000Z",
          endedAt: null,
        },
      ],
    },
    {
      agent: "claude",
      id: "ship",
      kind: "skill",
      does: "ship",
      next: [{ answer: null, to: null, taken: false }],
      status: null,
      session: "new",
      max: null,
      stepRuns: [],
    },
  ],
};

const RUN: TaskRun = {
  agent: "claude",
  taskId: TASK_ID,
  runId: "run-1",
  flowName: "ship",
  number: 1,
  keptFrom: null,
  numbered: false,
  status: "running",
  stop: null,
  paused: false,
  stepIndex: 1,
  stepCount: 3,
  outputs: [],
  steps: STEPS.steps
    .flatMap((step) => step.stepRuns)
    .map((stepRun) => ({ ...stepRun, sub: null })),
};

const NO_ASK: GraphAskProps = {
  graphAsk: null,
  onGraphAsked: () => undefined,
};

beforeEach(() => {
  localStorage.clear();
  resetStores();
  host.shortcuts.clear();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.automations.mockReset();
  host.automations.mockResolvedValue({ automations: [] });
  host.stepsOfRun.mockReset();
  host.stepsOfRun.mockResolvedValue(STEPS);
  host.taskCost.mockReset();
  host.taskCost.mockResolvedValue(null);
  host.runs.mockReset();
  host.runs.mockResolvedValue({
    runs: [
      {
        seq: 1,
        attempt: 0,
        ending: "code",
        exitCode: 1,
        startedAt: "2026-12-18T10:20:00.000Z",
        endedAt: "2026-12-18T10:20:48.000Z",
      },
    ],
  });
  host.runStep.mockReset();
  host.runStep.mockResolvedValue(null);
  host.resumeRun.mockReset();
  host.pauseRun.mockReset();
  host.runAgainView.mockReset();
  host.author.mockReset();
  host.author.mockResolvedValue({
    id: "0190a4c0-0000-7000-8000-0000000000cc",
    name: "Alex",
  });
});

function press(id: ShortcutFired["id"]): void {
  act(() => {
    for (const listener of host.shortcuts) listener({ id, index: 0 });
  });
}

function renderLine(run: TaskRun = RUN, graphAsk: GraphAskProps = NO_ASK) {
  let showNext: ((next: TaskRun) => void) | null = null;
  function ShownLine() {
    const [shown, setShown] = useState(run);
    showNext = setShown;
    return <FlowRunLine taskId={TASK_ID} run={shown} now={NOW} {...graphAsk} />;
  }
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const rootRoute = createRootRoute({
    component: ShownLine,
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return {
    unmount,
    showRun: (next: TaskRun): void => {
      act(() => showNext?.(next));
    },
  };
}

async function line() {
  return screen.findByRole("button", { name: /\/ship/ });
}

it("arrives folded, naming the flow, its current step and its place", async () => {
  renderLine();

  const button = await line();
  expect(button).toHaveAttribute("aria-expanded", "false");
  expect(await within(button).findByText("test · round 2 of 3")).toBeVisible();
  expect(within(button).getByText("Step 2 of 3")).toBeVisible();
  expect(
    within(button).getByRole("img", { name: "step 2 of 3" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("link", { name: /^(?:Open step|Answer)$/u }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("list", { name: "Steps" })).not.toBeInTheDocument();
});

it("leads to the step that waits for an answer", async () => {
  renderLine({
    ...RUN,
    status: "suspended",
    steps: RUN.steps.map((step) =>
      step.seq === 2 ? { ...step, status: "suspended" } : step,
    ),
  });

  expect(await screen.findByRole("link", { name: "Answer" })).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/runs/run-1/steps/2`,
  );
});

it("unfolds with a click and with →, and folds back with ←", async () => {
  renderLine();
  const button = await line();

  await userEvent.click(button);
  expect(button).toHaveAttribute("aria-expanded", "true");
  const steps = await screen.findByRole("list", { name: "Steps" });
  expect(button).toHaveAttribute("aria-controls", steps.parentElement?.id);

  fireEvent.keyDown(button, { key: "ArrowLeft" });
  expect(button).toHaveAttribute("aria-expanded", "false");
  fireEvent.keyDown(button, { key: "ArrowRight" });
  expect(button).toHaveAttribute("aria-expanded", "true");
});

it("lists every step, who started the run and from which base", async () => {
  renderLine();
  await userEvent.click(await line());

  expect(
    await screen.findByText("Started 45m ago by Alex (you) · origin/main"),
  ).toBeVisible();
  const steps = await screen.findByRole("list", { name: "Steps" });
  const rows = within(steps).getAllByRole("listitem");
  expect(rows.map((row) => row.dataset.step)).toEqual([
    "build",
    "test",
    "ship",
  ]);
  expect(within(steps).getByText("Not reached")).toBeVisible();
  expect(within(steps).getByText("2 rounds")).toBeVisible();
});

it("names the agent of each session step, and of no script step", async () => {
  host.stepsOfRun.mockResolvedValue({
    ...STEPS,
    steps: STEPS.steps.map((step) =>
      step.id === "ship" ? { ...step, agent: "codex" } : step,
    ),
  });
  renderLine();
  await userEvent.click(await line());

  const steps = await screen.findByRole("list", { name: "Steps" });
  const [build, test, ship] = within(steps).getAllByRole("listitem");
  if (build === undefined || test === undefined || ship === undefined)
    throw new Error("the run lists three steps");
  expect(within(build).getByText("Claude")).toBeVisible();
  expect(within(ship).getByText("Codex")).toBeVisible();
  expect(within(test).queryByText(/Claude|Codex/)).not.toBeInTheDocument();
});

it("shows no token count for the run nor for any step, folded or unfolded", async () => {
  renderLine();
  const folded = await line();
  expect(folded).not.toHaveTextContent(/token/iu);

  await userEvent.click(folded);

  const steps = await screen.findByRole("list", { name: "Steps" });
  expect(steps).not.toHaveTextContent(/token/iu);
});

it("says what the run cost, folded, and what each of its steps cost, unfolded", async () => {
  const step = { runId: "run-1", attempt: 0 };
  host.taskCost.mockResolvedValue({
    total: { usd: 9, notKnown: [] },
    runs: [{ runId: "run-1", parent: null, amount: { usd: 9, notKnown: [] } }],
    steps: [
      { ...step, seq: 0, amount: { usd: 3, notKnown: [] } },
      { ...step, seq: 2, amount: { usd: 6, notKnown: [] } },
    ],
    sessions: [],
  });
  renderLine();
  await screen.findByText("$9.00");

  await userEvent.click(await line());

  const steps = await screen.findByRole("list", { name: "Steps" });
  expect(within(steps).getByText("$3.00")).toBeVisible();
  expect(within(steps).queryByText("$9.00")).not.toBeInTheDocument();
});

it("opens the log of each round of a step played more than once", async () => {
  renderLine();
  await userEvent.click(await line());

  const steps = await screen.findByRole("list", { name: "Steps" });
  const first = await within(steps).findByRole("link", { name: /Round 1/ });
  expect(first).toHaveAttribute("href", `/tasks/${TASK_ID}/runs/run-1/steps/1`);
  expect(within(first).getByText("exit 1 · 48s")).toBeVisible();
  expect(within(steps).getByRole("link", { name: /Round 2/ })).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/runs/run-1/steps/2`,
  );
});

it("says Done once the run succeeded, with nothing to answer", async () => {
  renderLine({ ...RUN, status: "success", stepIndex: 3 });

  const button = await line();
  expect(within(button).getByText("Done")).toBeVisible();
});

it("says where a failed run stopped", async () => {
  renderLine({ ...RUN, status: "failed" });

  expect(await within(await line()).findByText("Failed at test")).toBeVisible();
});

function failedAt<Step extends { seq: number }>(step: Step) {
  return step.seq === 2 ? { ...step, status: "failed" as const } : step;
}

it("says Failed in red, on the run and on its step, while the run waits on a failed step", async () => {
  host.stepsOfRun.mockResolvedValue({
    ...STEPS,
    steps: STEPS.steps.map((step) =>
      step.id === "test"
        ? { ...step, status: "failed", stepRuns: step.stepRuns.map(failedAt) }
        : step,
    ),
  });
  renderLine({
    ...RUN,
    status: "waiting",
    stop: { kind: "failed" },
    steps: RUN.steps.map(failedAt),
  });

  const button = await line();
  expect(await within(button).findByText("Failed at test")).toHaveClass(
    "text-destructive",
  );
  expect(within(button).getByRole("img", { name: "Failed" })).toBeVisible();
  expect(within(button).getAllByTestId("run-segment")[1]).toHaveClass(
    "bg-destructive",
  );

  await userEvent.click(button);
  const steps = await screen.findByRole("list", { name: "Steps" });
  const [build, test] = within(steps).getAllByRole("listitem");
  if (build === undefined || test === undefined) throw new Error("no step");
  for (const said of within(test).getAllByText("Failed")) {
    expect(said).toHaveClass("text-destructive");
  }
  expect(within(build).getByText("Done")).not.toHaveClass("text-destructive");
});

it("says a run is paused and resumes it", async () => {
  host.resumeRun.mockResolvedValue({ target: null });
  renderLine({
    ...RUN,
    stop: { kind: "paused" },
    paused: true,
    status: "waiting",
    steps: RUN.steps.map((step) => ({ ...step, status: "success" })),
  });

  const button = await line();
  expect(await within(button).findByText("Paused at test")).toBeVisible();
  expect(within(button).getByRole("img", { name: "Paused" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Resume" }));

  expect(host.resumeRun).toHaveBeenCalledExactlyOnceWith({ runId: "run-1" });
});

it("says a run was launched from the working tree", async () => {
  host.stepsOfRun.mockResolvedValue({
    ...STEPS,
    source: { kind: "working-tree" },
  });
  renderLine();
  await userEvent.click(await line());

  expect(
    await screen.findByText("Started 45m ago by Alex (you) · working tree"),
  ).toBeVisible();
});

it("names no source for a run of a flow that comes from no repository", async () => {
  host.stepsOfRun.mockResolvedValue({ ...STEPS, source: null });
  renderLine();
  await userEvent.click(await line());

  expect(
    await screen.findByText("Started 45m ago by Alex (you)"),
  ).toBeVisible();
});

it("says the run was started by you when the author has no name of their own", async () => {
  host.author.mockResolvedValue({
    id: "0190a4c0-0000-7000-8000-0000000000cc",
    name: "You",
  });
  renderLine();
  await userEvent.click(await line());

  expect(
    await screen.findByText("Started 45m ago by you · origin/main"),
  ).toBeVisible();
});

it("shows it is loading the steps while they are on their way", async () => {
  host.stepsOfRun.mockReturnValue(new Promise(() => {}));
  renderLine();
  await userEvent.click(await line());

  expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();
  expect(screen.queryByRole("list", { name: "Steps" })).not.toBeInTheDocument();
});

it("says the steps could not be loaded when the host fails to read them", async () => {
  host.stepsOfRun.mockRejectedValue(new Error("down"));
  renderLine();
  await userEvent.click(await line());

  expect(
    await screen.findByText("The steps of this run could not be loaded."),
  ).toBeVisible();
  expect(screen.queryByRole("list", { name: "Steps" })).not.toBeInTheDocument();
});

it("lists no steps and shows no error when the host finds no such run", async () => {
  host.stepsOfRun.mockResolvedValue(null);
  renderLine();
  await userEvent.click(await line());

  await vi.waitFor(() => {
    expect(
      screen.queryByRole("status", { name: "Loading" }),
    ).not.toBeInTheDocument();
  });
  expect(
    screen.queryByText("The steps of this run could not be loaded."),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("list", { name: "Steps" })).not.toBeInTheDocument();
});

async function showGraph(run: TaskRun = RUN) {
  renderLine(run);
  await userEvent.click(await line());
  await userEvent.click(await screen.findByRole("button", { name: "Graph" }));
  return screen.findByRole("group", { name: "Flow graph" });
}

function node(graph: HTMLElement, name: RegExp) {
  return within(graph).getByRole("button", { name });
}

it("shows the steps as a list first, and the graph in the same place with Graph", async () => {
  renderLine();
  await userEvent.click(await line());

  const views = await screen.findByRole("group", { name: "View" });
  expect(within(views).getByRole("button", { name: "List" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await userEvent.click(within(views).getByRole("button", { name: "Graph" }));

  const graph = await screen.findByRole("group", { name: "Flow graph" });
  expect(screen.queryByRole("list", { name: "Steps" })).not.toBeInTheDocument();
  expect(within(graph).getByText("Read only")).toBeVisible();
  expect(
    within(graph).getByText("Drag to move · ⌘ + scroll to zoom"),
  ).toBeVisible();
  expect(
    within(graph)
      .getAllByRole("button", { name: /\/build|scripts\/test\.sh|\/ship/ })
      .map((button) => button.dataset.step),
  ).toEqual(["build", "test", "ship"]);
  expect(within(graph).getByText("end")).toBeVisible();
});

it("keeps the last view of each task", async () => {
  await showGraph();

  document.body.replaceChildren();
  renderLine();
  await userEvent.click(await line());

  expect(
    await screen.findByRole("group", { name: "Flow graph" }),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "List" }));
  expect(await screen.findByRole("list", { name: "Steps" })).toBeVisible();
});

it("draws each node's title and counter on one line and its details below", async () => {
  const graph = await showGraph();

  const test = node(graph, /scripts\/test\.sh/);
  expect(within(test).getByText("scripts/test.sh")).toBeVisible();
  expect(within(test).getByText("2 rounds")).toBeVisible();
  expect(within(test).getByText("round 2 of 3")).toBeVisible();
  expect(test).toHaveAccessibleDescription(/^Goes to ship/);
  expect(test).toHaveAttribute("aria-current", "step");
  expect(within(node(graph, /\/build/)).getByText("/build")).toBeVisible();
  const ship = node(graph, /\/ship/);
  expect(within(ship).getByText("Not reached")).toBeVisible();
  expect(ship).toHaveAttribute("data-reached", "false");
});

it("tells on each node where its next: goes and labels the answers on the edges", async () => {
  const graph = await showGraph();

  expect(node(graph, /\/build/)).toHaveAccessibleDescription(
    /Goes to test \(taken\)/,
  );
  expect(node(graph, /scripts\/test\.sh/)).toHaveAccessibleDescription(
    /Goes to ship on pass, to test on fail \(taken\)/,
  );
  expect(node(graph, /\/ship/)).toHaveAccessibleDescription(/Goes to the end/);
  expect(within(graph).getByText("pass")).toBeVisible();
  expect(within(graph).getByText("fail")).toBeVisible();
});

it("fills the panel with the current step, then with the node clicked", async () => {
  const graph = await showGraph();

  const panel = screen.getByRole("region", { name: "Step test" });
  expect(within(panel).getByText("Log")).toBeVisible();
  expect(within(panel).getByText("round 2 of 3")).toBeVisible();
  expect(within(panel).getByText("Rounds · 2")).toBeVisible();
  const opens = within(panel).getAllByRole("link", { name: /Open/ });
  expect(opens.map((open) => open.getAttribute("href"))).toEqual([
    `/tasks/${TASK_ID}/runs/run-1/steps/1`,
    `/tasks/${TASK_ID}/runs/run-1/steps/2`,
  ]);

  await userEvent.click(node(graph, /\/build/));

  const build = screen.getByRole("region", { name: "Step build" });
  expect(node(graph, /\/build/)).toHaveAttribute("aria-pressed", "true");
  expect(within(build).getByText("Session")).toBeVisible();
  expect(within(build).getAllByText("Done")).toHaveLength(2);
  expect(
    within(build).getByRole("list", { name: "Sessions" }),
  ).toHaveTextContent(/^Round 1\s*Done/);
  expect(within(build).getByText("Sessions · 1")).toBeVisible();
  expect(within(build).getByRole("link", { name: /Open/ })).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/sessions/s-build`,
  );

  await userEvent.click(node(graph, /\/ship/));

  const ship = screen.getByRole("region", { name: "Step ship" });
  expect(within(ship).getByText("Sessions · 0")).toBeVisible();
  expect(within(ship).queryByRole("link")).not.toBeInTheDocument();
});

it("opens the graph with ⌥⌘G, closes it with ⌥⌘G again or with esc", async () => {
  renderLine();
  const button = await line();

  press("toggle-flow-graph");
  expect(button).toHaveAttribute("aria-expanded", "true");
  const graph = await screen.findByRole("group", { name: "Flow graph" });

  press("toggle-flow-graph");
  expect(await screen.findByRole("list", { name: "Steps" })).toBeVisible();
  expect(graph).not.toBeInTheDocument();

  press("toggle-flow-graph");
  const again = await screen.findByRole("group", { name: "Flow graph" });
  await userEvent.click(node(again, /\/build/));
  await userEvent.keyboard("{Escape}");
  expect(await screen.findByRole("list", { name: "Steps" })).toBeVisible();
  expect(button).toHaveAttribute("aria-expanded", "true");
});

it("opens the graph on the step it is asked for, once, then lets the ask go", async () => {
  const onGraphAsked = vi.fn<() => void>();
  renderLine(RUN, { graphAsk: { step: "build" }, onGraphAsked });

  const button = await line();
  expect(button).toHaveAttribute("aria-expanded", "true");
  const graph = await screen.findByRole("group", { name: "Flow graph" });
  expect(node(graph, /\/build/)).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("region", { name: "Step build" })).toBeVisible();
  expect(onGraphAsked).toHaveBeenCalledOnce();
});

it("opens the graph on the current step when asked for no step", async () => {
  renderLine(RUN, { graphAsk: { step: null }, onGraphAsked: () => undefined });

  const graph = await screen.findByRole("group", { name: "Flow graph" });
  expect(node(graph, /test/)).toHaveAttribute("aria-pressed", "true");
});

it("opens the last session of a node from its right click, and gives a log node no menu", async () => {
  const graph = await showGraph();

  fireEvent.contextMenu(node(graph, /\/build/));

  const menu = await screen.findByRole("menu");
  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual(["Open the last session"]);
  expect(
    within(menu).getByRole("menuitem", { name: "Open the last session" }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/sessions/s-build`);

  await userEvent.keyboard("{Escape}");
  fireEvent.contextMenu(node(graph, /test/));

  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
});

const WAITING_FLOW: FlowRun = {
  runId: "run-1",
  status: "waiting",
  flowName: "ship",
  source: null,
  steps: [
    {
      kind: "skill",
      id: "build",
      skill: "build",
      version: null,
      args: null,
      prompt: "/build",
      transition: "waits",
      status: "success",
      round: 0,
    },
    {
      kind: "script",
      id: "test",
      path: "scripts/test.sh",
      transition: "goes-on",
      outputs: {},
      status: "failed",
      round: 1,
    },
    {
      kind: "skill",
      id: "ship",
      skill: "ship",
      version: null,
      args: null,
      prompt: "/ship",
      transition: "waits",
      status: null,
      round: 0,
    },
  ],
  seq: 2,
  stepIndex: 1,
  round: 1,
  missing: [],
  continues: false,
  skipTo: [],
  reruns: [],
  stop: { kind: "failed" },
  conflict: null,
  suspension: null,
  answer: null,
  paused: false,
  done: false,
  upcoming: null,
  next: null,
  parent: null,
};

it("restarts the run from a node it played, from its right click, once no step runs", async () => {
  host.runStep.mockResolvedValue({
    run: WAITING_FLOW,
    seq: 2,
    taskId: TASK_ID,
  });
  const graph = await showGraph({ ...RUN, status: "waiting" });

  fireEvent.contextMenu(node(graph, /test/));
  const menu = await screen.findByRole("menu");
  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual(["Restart the run from here…"]);
  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Restart the run from here…" }),
  );

  const dialog = await screen.findByRole("dialog", {
    name: "Restart /ship from test?",
  });
  expect(dialog).toHaveTextContent(
    "Steps 2 to 3 run again, with the flow as it was when the run started. Step 1 keeps its results.",
  );
  expect(host.runStep).toHaveBeenCalledWith({ runId: "run-1", seq: 2 });
  expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");

  fireEvent.contextMenu(node(graph, /ship/));
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
});

const NOT_CHANGED: RunAgainView = {
  runId: "run-1",
  taskId: TASK_ID,
  flowId: "project:/code:ship",
  flowName: "ship",
  number: 2,
  from: "worktree",
  level: "project",
  source: null,
  commitBefore: null,
  commitAfter: null,
  refused: null,
  rows: [],
  flowGone: false,
  unchanged: true,
  changed: false,
  ...SAME_LABELS,
  inWorktree: true,
  code: null,
  ab: null,
};

const PAUSED: Partial<TaskRun> = {
  status: "waiting",
  paused: true,
  stop: { kind: "paused" },
};

const AGAIN_GREYED =
  "Run again with the modified flow…The flow has not changed since this run";

async function openFlowActions(): Promise<void> {
  const trigger = await screen.findByRole("button", { name: "Flow actions" });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  await screen.findByRole("menu");
}

function entries(): (string | null)[] {
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
}

it.each<[string, Partial<TaskRun>, string[]]>([
  ["works", {}, ["Pause flow", "Stop flow…"]],
  ["is paused", PAUSED, ["Resume flow", "Restart from step…", "Stop flow…"]],
  [
    "waits for an answer",
    { status: "suspended" },
    ["Pause flow", "Restart from step…", "Stop flow…"],
  ],
  [
    "waits on a failed step",
    { status: "waiting", stop: { kind: "failed" } },
    ["Restart from step…", "Stop flow…"],
  ],
  ["is done", { status: "success" }, ["Restart from step…", AGAIN_GREYED]],
  ["was stopped", { status: "canceled" }, ["Restart from step…", AGAIN_GREYED]],
])(
  "offers in its menu what a run that %s allows",
  async (_state, over, all) => {
    host.runAgainView.mockResolvedValue(NOT_CHANGED);
    host.runStep.mockResolvedValue({
      run: { ...WAITING_FLOW, status: over.status ?? "running" },
      seq: 2,
      taskId: TASK_ID,
    });
    renderLine({ ...RUN, ...over });
    await vi.waitFor(() => {
      expect(host.runStep).toHaveBeenCalledWith({ runId: "run-1", seq: 2 });
    });

    await openFlowActions();

    await expect.poll(entries).toEqual(all);
  },
);

it("offers to pause or stop a run no step of which was read yet", async () => {
  renderLine({ ...RUN, steps: [] });

  await openFlowActions();

  expect(entries()).toEqual(["Pause flow", "Stop flow…"]);
});

it("resumes from its menu the sub-flow that is paused, not the run above it", async () => {
  host.resumeRun.mockResolvedValue({ target: null });
  renderLine(withPausedChild());

  await openFlowActions();
  expect(entries()).toEqual(["Resume flow", "Stop flow…"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Resume flow" }));

  await vi.waitFor(() => {
    expect(host.resumeRun).toHaveBeenCalledExactlyOnceWith({ runId: "child" });
  });
});

it("says the run is pausing as soon as Pause is picked, before the host answers", async () => {
  host.pauseRun.mockReturnValue(new Promise(() => undefined));
  renderLine();
  await openFlowActions();

  fireEvent.click(screen.getByRole("menuitem", { name: "Pause flow" }));

  expect(
    await within(await line()).findByRole("img", { name: "Pausing" }),
  ).toBeVisible();
  await openFlowActions();
  expect(entries()).toEqual(["Stop flow…"]);
});

it("leaves Resume out of reach until the host has paused the run", async () => {
  host.pauseRun.mockReturnValue(new Promise(() => undefined));
  renderLine({
    ...RUN,
    status: "waiting",
    steps: RUN.steps.map((step) => ({ ...step, status: "success" })),
  });
  await openFlowActions();

  fireEvent.click(screen.getByRole("menuitem", { name: "Pause flow" }));

  expect(await screen.findByRole("button", { name: "Resume" })).toBeDisabled();
});

it("keeps the input typed in the restart dialog when the run moves on meanwhile", async () => {
  host.runStep.mockResolvedValueOnce({
    run: { ...WAITING_FLOW, status: "suspended" },
    seq: 2,
    taskId: TASK_ID,
  });
  const waiting: TaskRun = { ...RUN, status: "suspended" };
  const { showRun } = renderLine(waiting);
  await openFlowActions();
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Restart from step…" }),
  );
  await userEvent.click(await screen.findByRole("menuitem", { name: /build/ }));
  const typed = await screen.findByRole("textbox", { name: /Input of build/ });
  await userEvent.type(typed, "with care");

  host.runStep.mockReturnValue(new Promise(() => undefined));
  const last = RUN.steps.at(-1);
  if (last === undefined) throw new Error("the run has no step");
  showRun({ ...waiting, steps: [...RUN.steps, { ...last, seq: 3 }] });
  await vi.waitFor(() => {
    expect(host.runStep).toHaveBeenCalledWith({ runId: "run-1", seq: 3 });
  });

  expect(screen.getByRole("textbox", { name: /Input of build/ })).toHaveValue(
    "with care",
  );
});

it("stays folded when Resume or its menu is clicked", async () => {
  host.resumeRun.mockResolvedValue({ target: null });
  renderLine({
    ...RUN,
    ...PAUSED,
    steps: RUN.steps.map((step) => ({ ...step, status: "success" })),
  });

  await userEvent.click(await screen.findByRole("button", { name: "Resume" }));
  await openFlowActions();
  fireEvent.click(screen.getByRole("menuitem", { name: "Resume flow" }));

  expect(await line()).toHaveAttribute("aria-expanded", "false");
});

it("stays folded when Answer is clicked", async () => {
  renderLine({
    ...RUN,
    status: "suspended",
    steps: RUN.steps.map((step) =>
      step.seq === 2 ? { ...step, status: "suspended" } : step,
    ),
  });

  await userEvent.click(await screen.findByRole("link", { name: "Answer" }));

  expect(await line()).toHaveAttribute("aria-expanded", "false");
});

const WITH_OUTPUT: StepsOfRun = {
  ...STEPS,
  steps: STEPS.steps.map((step) =>
    step.id === "build"
      ? {
          ...step,
          stepRuns: step.stepRuns.map((stepRun) => ({
            ...stepRun,
            outputs: [
              {
                key: "report",
                value: "out/run.html",
                type: "file" as const,
                refresh: null,
                show: false,
              },
            ],
          })),
        }
      : step,
  ),
};

it("shows a step's outputs under its runs, hidden from the header or not", async () => {
  host.stepsOfRun.mockResolvedValue(WITH_OUTPUT);
  renderLine();
  await userEvent.click(await line());

  const outputs = await screen.findByRole("list", { name: "Outputs of build" });
  expect(
    within(outputs).getByRole("button", { name: /^report:\s?run\.html/u }),
  ).toBeVisible();
  expect(
    screen.queryByRole("list", { name: "Outputs of test" }),
  ).not.toBeInTheDocument();
});

it("lists the picked node's outputs in the panel", async () => {
  host.stepsOfRun.mockResolvedValue(WITH_OUTPUT);
  const graph = await showGraph();

  expect(
    within(screen.getByRole("region", { name: "Step test" })).queryByRole(
      "definition",
    ),
  ).not.toBeInTheDocument();

  await userEvent.click(node(graph, /\/build/));

  const build = screen.getByRole("region", { name: "Step build" });
  const outputs = within(build).getByLabelText("Outputs");
  expect(within(outputs).getByText("report")).toBeVisible();
  expect(
    within(outputs).getByRole("button", { name: /^report:\s?run\.html/u }),
  ).toBeVisible();
});

const TRY_VARIANTS: StepsOfRun = {
  ...STEPS,
  steps: STEPS.steps.map((step, index) =>
    index === 0
      ? {
          ...step,
          id: "try",
          status: "running",
          stepRuns: [
            {
              seq: 0,
              stepId: "try",
              workflow: null,
              round: 0,
              looped: false,
              earlierSessionIds: [],
              attempts: [],
              kept: false,
              outputs: [],
              answer: null,
              keepFailure: null,
              variants: [
                {
                  label: "terse",
                  rank: 1,
                  status: "success",
                  kept: null,
                  skill: "terse",
                  model: "opus",
                  dir: ".verdikt/runs/run-1/try/terse",
                  documents: "variants/terse",
                  budget: null,
                  budgetReached: false,
                  failure: null,
                  worktree: null,
                  seq: 0,
                },
                {
                  label: "bold",
                  rank: 2,
                  status: null,
                  kept: null,
                  skill: null,
                  model: null,
                  dir: ".verdikt/runs/run-1/try/bold",
                  documents: "variants/bold",
                  budget: null,
                  budgetReached: false,
                  failure: null,
                  worktree: null,
                  seq: null,
                },
              ],
              status: "success",
              target: { kind: "session", sessionId: "s-terse" },
              item: { index: 0, count: 2, label: "terse" },
              lane: null,
              workspace: "shared",
              merge: null,
              join: null,
              resolving: null,
              agent: "claude",
              startedAt: "2026-12-18T10:15:00.000Z",
              endedAt: "2026-12-18T10:20:00.000Z",
            },
          ],
        }
      : step,
  ),
};

it("lists the variants of a step, opening the session of each one that ran", async () => {
  host.stepsOfRun.mockResolvedValue(TRY_VARIANTS);
  renderLine();
  await userEvent.click(await line());

  const steps = await screen.findByRole("list", { name: "Steps" });
  expect(await within(steps).findByText("2 variants")).toBeVisible();
  const terse = within(steps).getByRole("link", { name: /terse/ });
  expect(terse).toHaveAttribute("href", `/tasks/${TASK_ID}/sessions/s-terse`);
  expect(
    within(terse).getByText("skill /terse · opus · changes set aside"),
  ).toBeVisible();
  expect(
    within(steps).getByText("queued, starts from the same point"),
  ).toBeVisible();
  expect(
    within(steps).queryByRole("link", { name: /bold/ }),
  ).not.toBeInTheDocument();
});

it("says once, under its row, why a variant failed and why the keep of its step failed", async () => {
  host.stepsOfRun.mockResolvedValue({
    ...TRY_VARIANTS,
    steps: TRY_VARIANTS.steps.map((step) => ({
      ...step,
      stepRuns: step.stepRuns.map((stepRun) => ({
        ...stepRun,
        keepFailure:
          stepRun.variants === null ? null : "The winner could not be applied.",
        variants:
          stepRun.variants?.map((variant) =>
            variant.label === "terse"
              ? { ...variant, failure: "Its changes could not be set aside." }
              : variant,
          ) ?? null,
      })),
    })),
  });
  renderLine();
  await userEvent.click(await line());

  const steps = await screen.findByRole("list", { name: "Steps" });
  expect(
    await within(steps).findByText("Its changes could not be set aside."),
  ).toBeVisible();
  expect(
    within(steps).getAllByText("The winner could not be applied."),
  ).toHaveLength(1);
});

it("draws a dashed node for each lane worktree a step played in, joined into the step that keeps one", async () => {
  const [build] = STEPS.steps;
  const played = build?.stepRuns[0];
  if (build === undefined || played === undefined) throw new Error("no step");
  const lane = (seq: number, label: string) => ({
    ...played,
    seq,
    item: { index: seq, count: 2, label },
    lane: { worktree: `build-${label}`, port: 3100 + seq },
    workspace: "own" as const,
    merge: null,
    join: null,
    agent: null,
  });
  host.stepsOfRun.mockResolvedValue({
    ...STEPS,
    steps: [
      { ...build, stepRuns: [lane(0, "api"), lane(1, "ui")] },
      ...STEPS.steps.slice(1),
    ],
  });

  const graph = await showGraph();

  expect(within(graph).getByText("own · build-api")).toBeVisible();
  expect(within(graph).getByText("own · build-ui")).toBeVisible();
  expect(
    within(node(graph, /scripts\/test\.sh/)).getByText(
      "keeps one · merge: winner",
    ),
  ).toBeVisible();
});

it("says a choose step whose flow names it merge still keeps one lane", async () => {
  const [build, test] = STEPS.steps;
  const played = build?.stepRuns[0];
  if (build === undefined || test === undefined || played === undefined) {
    throw new Error("no step");
  }
  host.stepsOfRun.mockResolvedValue({
    ...STEPS,
    steps: [
      {
        ...build,
        stepRuns: ["api", "ui"].map((label, seq) => ({
          ...played,
          seq,
          item: { index: seq, count: 2, label },
          lane: { worktree: `build-${label}`, port: null },
          workspace: "own" as const,
          merge: null,
          join: null,
          agent: null,
        })),
      },
      { ...test, kind: "choose", does: "merge", stepRuns: [] },
      ...STEPS.steps.slice(2),
    ],
  });

  const graph = await showGraph();

  expect(within(graph).getByText("keeps one · merge: winner")).toBeVisible();
});

it("says a merge step that joins the lanes keeps them all", async () => {
  const [build, test] = STEPS.steps;
  const played = build?.stepRuns[0];
  if (build === undefined || test === undefined || played === undefined) {
    throw new Error("no step");
  }
  const lane = (seq: number, label: string) => ({
    ...played,
    seq,
    item: { index: seq, count: 2, label },
    lane: { worktree: `build-${label}`, port: null },
    workspace: "own" as const,
    merge: null,
    join: null,
    agent: null,
  });
  host.stepsOfRun.mockResolvedValue({
    ...STEPS,
    steps: [
      { ...build, stepRuns: [lane(0, "api"), lane(1, "ui")] },
      { ...test, kind: "merge", does: "merge", stepRuns: [] },
      ...STEPS.steps.slice(2),
    ],
  });

  const graph = await showGraph();

  expect(
    within(node(graph, /merge/)).getByText("keeps all · merge: all"),
  ).toBeVisible();
});

it("draws the join of a part in conflict in the destructive tone", async () => {
  const [build, test] = STEPS.steps;
  const played = build?.stepRuns[0];
  if (build === undefined || test === undefined || played === undefined) {
    throw new Error("no step");
  }
  const lane = (seq: number, label: string) => ({
    ...played,
    seq,
    item: { index: seq, count: 2, label },
    lane: { worktree: `build-${label}`, port: null },
    workspace: "own" as const,
    merge: null,
    join: null,
    agent: null,
  });
  const merging = {
    ...played,
    seq: 2,
    stepId: test.id,
    status: "waiting" as const,
    merge: {
      phase: "resolving" as const,
      lanes: [
        {
          lane: "api",
          outcome: "merged" as const,
          paths: [],
          hunks: 0,
          unmarked: [],
        },
        {
          lane: "ui",
          outcome: "conflict" as const,
          paths: ["a.ts"],
          hunks: 1,
          unmarked: [],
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
    },
  };
  host.stepsOfRun.mockResolvedValue({
    ...STEPS,
    steps: [
      { ...build, stepRuns: [lane(0, "api"), lane(1, "ui")] },
      { ...test, does: "merge", stepRuns: [merging] },
      ...STEPS.steps.slice(2),
    ],
  });

  const graph = await showGraph();

  const conflicts = within(graph)
    .getAllByTestId("flow-edge")
    .filter((edge) => edge.dataset.conflict === "true");
  expect(conflicts).toHaveLength(1);
  expect(conflicts[0]).toHaveClass("stroke-destructive");
});

const FINAL_RUN = {
  agent: null,
  workflow: null,
  seq: 3,
  stepId: "ship",
  round: 0,
  looped: false,
  earlierSessionIds: [],
  kept: false,
  status: "running" as const,
  target: { kind: "step" as const, runId: "run-1", seq: 3 },
  item: null,
  lane: null,
  workspace: "shared" as const,
  merge: null,
  join: null,
  resolving: null,
  variants: null,
  keepFailure: null,
  sub: null,
};

const WITH_SUB_FLOW: StepsOfRun = {
  ...STEPS,
  steps: STEPS.steps.map((step) =>
    step.id === "ship"
      ? {
          ...step,
          agent: null,
          does: "/final",
          session: null,
          status: "running" as const,
          stepRuns: [
            {
              ...FINAL_RUN,
              attempts: [],
              outputs: [],
              answer: null,
              startedAt: "2026-12-18T10:59:00.000Z",
              endedAt: null,
            },
          ],
        }
      : step,
  ),
};

const RUN_WITH_SUB_FLOW: TaskRun = {
  ...RUN,
  stepIndex: 2,
  steps: [
    ...RUN.steps,
    {
      ...FINAL_RUN,
      sub: {
        runId: "child",
        flowName: "final",
        status: "running",
        stop: null,
        paused: false,
        stepIndex: 1,
        stepCount: 2,
        steps: [
          {
            ...FINAL_RUN,
            agent: "claude",
            seq: 0,
            stepId: "open-pr",
            status: "success",
            target: { kind: "session", sessionId: "s-open-pr" },
          },
          {
            ...FINAL_RUN,
            seq: 1,
            stepId: "tell",
            target: { kind: "step", runId: "child", seq: 1 },
          },
        ],
      },
    },
  ],
};

it("lists the sub-steps of a flow: step under it, each opening its session or its log, with the flow named on the step", async () => {
  host.stepsOfRun.mockResolvedValue(WITH_SUB_FLOW);
  renderLine(RUN_WITH_SUB_FLOW);
  await userEvent.click(await line());

  const steps = await screen.findByRole("list", { name: "Steps" });
  expect(within(steps).getByText("flow /final")).toBeVisible();
  const subSteps = within(steps).getByRole("list", {
    name: "Sub-steps of ship",
  });
  expect(
    within(subSteps).getByRole("link", { name: /open-pr/ }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/sessions/s-open-pr`);
  expect(within(subSteps).getByRole("link", { name: /tell/ })).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/runs/child/steps/1`,
  );
});

function withPausedChild(): TaskRun {
  const steps = RUN_WITH_SUB_FLOW.steps.at(-1)?.sub?.steps ?? [];
  return withChild({
    status: "waiting",
    stop: { kind: "paused" },
    paused: true,
    steps: steps.map((step) => ({ ...step, status: "success" })),
  });
}

function withChild(over: Partial<SubFlowRun>): TaskRun {
  return {
    ...RUN_WITH_SUB_FLOW,
    steps: RUN_WITH_SUB_FLOW.steps.map((step) =>
      step.sub === null ? step : { ...step, sub: { ...step.sub, ...over } },
    ),
  };
}

it("says on the run and on the step that a sub-flow stopped on a failure waits for a decision, and opens the sub-step", async () => {
  host.stepsOfRun.mockResolvedValue(WITH_SUB_FLOW);
  const child = RUN_WITH_SUB_FLOW.steps.at(-1)?.sub?.steps ?? [];
  renderLine(
    withChild({
      status: "waiting",
      stop: { kind: "failed" },
      steps: child.map((step) =>
        step.seq === 1 ? { ...step, status: "failed" } : step,
      ),
    }),
  );

  const button = await line();
  expect(
    await within(button).findByText("ship · sub-flow waits for a decision"),
  ).toHaveClass("text-destructive");
  expect(
    screen.queryByRole("link", { name: /^(?:Open step|Answer)$/u }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Resume" }),
  ).not.toBeInTheDocument();

  await userEvent.click(button);
  const steps = await screen.findByRole("list", { name: "Steps" });
  expect(
    within(steps).getByText("Sub-flow waits for a decision"),
  ).toBeVisible();
  expect(within(steps).getByText("Failed")).toHaveClass("text-destructive");
});

it("says on the run and on the step that a sub-flow is paused, and resumes the sub-flow", async () => {
  host.stepsOfRun.mockResolvedValue(WITH_SUB_FLOW);
  host.resumeRun.mockResolvedValue({ target: null });
  renderLine(withPausedChild());

  const button = await line();
  expect(
    await within(button).findByText("ship · sub-flow paused"),
  ).toBeVisible();
  await userEvent.click(button);
  const steps = await screen.findByRole("list", { name: "Steps" });
  expect(within(steps).getByText("Sub-flow paused")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Resume" }));

  expect(host.resumeRun).toHaveBeenCalledExactlyOnceWith({ runId: "child" });
});

it("names no flow on a step that runs none", async () => {
  renderLine();
  await userEvent.click(await line());

  await screen.findByRole("list", { name: "Steps" });
  expect(screen.queryByText(/^flow \//)).not.toBeInTheDocument();
  expect(
    screen.queryByRole("list", { name: /^Sub-steps of/ }),
  ).not.toBeInTheDocument();
});

const CHILD_STEPS: StepsOfRun = {
  startedAt: "2026-12-18T10:59:00.000Z",
  source: null,
  inputs: [],
  steps: [
    {
      agent: "claude",
      id: "open-pr",
      kind: "skill",
      does: "open-pr",
      next: [{ answer: null, to: "tell", taken: true }],
      status: "success",
      session: "new",
      max: null,
      stepRuns: [
        {
          ...FINAL_RUN,
          agent: "claude",
          seq: 0,
          stepId: "open-pr",
          status: "success",
          target: { kind: "session", sessionId: "s-open-pr" },
          attempts: [],
          outputs: [],
          answer: null,
          startedAt: "2026-12-18T10:59:00.000Z",
          endedAt: "2026-12-18T10:59:30.000Z",
        },
      ],
    },
    {
      agent: null,
      id: "tell",
      kind: "script",
      does: "scripts/tell.sh",
      next: [{ answer: null, to: null, taken: false }],
      status: "running",
      session: null,
      max: null,
      stepRuns: [
        {
          ...FINAL_RUN,
          seq: 1,
          stepId: "tell",
          target: { kind: "step", runId: "child", seq: 1 },
          attempts: [],
          outputs: [],
          answer: null,
          startedAt: "2026-12-18T10:59:30.000Z",
          endedAt: null,
        },
      ],
    },
  ],
};

const FLOW_WITH_SUB_FLOW: FlowRun = {
  ...WAITING_FLOW,
  status: "running",
  steps: WAITING_FLOW.steps.map((step, index) =>
    index === 2
      ? {
          kind: "flow",
          id: "ship",
          flow: "final",
          foreach: false,
          transition: "goes-on",
          outputs: {},
          status: "running",
          round: 0,
        }
      : step,
  ),
};

it("draws a flow: step in the graph as a frame named after it and its flow, holding the steps of its child", async () => {
  host.stepsOfRun.mockImplementation(({ runId }) =>
    Promise.resolve(runId === "child" ? CHILD_STEPS : WITH_SUB_FLOW),
  );
  host.runStep.mockResolvedValue({
    run: FLOW_WITH_SUB_FLOW,
    seq: 2,
    taskId: TASK_ID,
  });
  const graph = await showGraph(RUN_WITH_SUB_FLOW);

  const frame = await within(graph).findByRole("group", {
    name: "ship · /final",
  });
  expect(within(frame).getByText("ship · /final")).toBeVisible();
  expect(
    within(frame).getByRole("link", { name: /\/open-pr/ }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/sessions/s-open-pr`);
  const tell = within(frame).getByRole("link", { name: /scripts\/tell\.sh/ });
  expect(tell).toHaveAttribute("href", `/tasks/${TASK_ID}/runs/child/steps/1`);
  expect(tell).toHaveAttribute("aria-current", "step");
  expect(
    within(graph).queryByRole("button", { name: /\/final/ }),
  ).not.toBeInTheDocument();
  expect(
    within(graph)
      .getAllByRole("button", { name: /\/build|scripts\/test\.sh/ })
      .map((button) => button.dataset.step),
  ).toEqual(["build", "test"]);
});

it("says on the frame of a flow: step that its sub-flow is paused", async () => {
  host.stepsOfRun.mockImplementation(({ runId }) =>
    Promise.resolve(runId === "child" ? CHILD_STEPS : WITH_SUB_FLOW),
  );
  host.runStep.mockResolvedValue({
    run: FLOW_WITH_SUB_FLOW,
    seq: 2,
    taskId: TASK_ID,
  });
  const graph = await showGraph(withPausedChild());

  expect(
    await within(graph).findByRole("group", {
      name: "ship · /final · paused",
    }),
  ).toBeInTheDocument();
});

it("draws a flow: step as a single node while its child has not started", async () => {
  host.stepsOfRun.mockResolvedValue(WITH_SUB_FLOW);
  const graph = await showGraph();

  expect(
    within(graph).queryByRole("group", { name: /· \// }),
  ).not.toBeInTheDocument();
  expect(node(graph, /\/final/)).toHaveAttribute("data-step", "ship");
});

it("arrives open on the only run of an automation, and stays as the user folds it", async () => {
  host.automations.mockResolvedValue({
    automations: [
      automation({
        runs: [occurrence({ task: { id: TASK_ID, place: "live" } })],
      }),
    ],
  });
  const { unmount } = renderLine({ ...RUN, numbered: false });

  await vi.waitFor(async () => {
    expect(await line()).toHaveAttribute("aria-expanded", "true");
  });
  fireEvent.click(await line());
  expect(await line()).toHaveAttribute("aria-expanded", "false");
  unmount();

  renderLine({ ...RUN, numbered: false });
  await vi.waitFor(() => {
    expect(host.automations).toHaveBeenCalledTimes(2);
  });
  expect(await line()).toHaveAttribute("aria-expanded", "false");
});

it("arrives folded on a run of an automation once its task has several", async () => {
  host.automations.mockResolvedValue({
    automations: [
      automation({
        runs: [occurrence({ task: { id: TASK_ID, place: "live" } })],
      }),
    ],
  });
  renderLine({ ...RUN, numbered: true });
  await vi.waitFor(() => {
    expect(host.automations).toHaveBeenCalled();
  });

  expect(await line()).toHaveAttribute("aria-expanded", "false");
});
