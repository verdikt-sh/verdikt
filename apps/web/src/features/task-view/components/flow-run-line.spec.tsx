import type {
  CommentAuthor,
  StepsOfRun,
  StepsOfRunRead,
  StepScriptRuns,
  TaskRun,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type * as Component from "~/features/task-view/components/flow-run-line";

const TASK_ID = "0190a4c0-0000-7000-8000-0000000000aa";
const NOW = new Date("2026-12-18T11:00:00.000Z");

const host = vi.hoisted(() => ({
  stepsOfRun: vi.fn<(input: { runId: string }) => Promise<StepsOfRunRead>>(),
  runs: vi.fn<(input: { runId: string }) => Promise<StepScriptRuns>>(),
  author: vi.fn<() => Promise<CommentAuthor>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    flow: { stepsOfRun: host.stepsOfRun },
    script: { runs: host.runs },
    comment: { author: host.author },
  });
});

const STEPS: StepsOfRun = {
  startedAt: "2026-12-18T10:15:00.000Z",
  base: "origin/main",
  steps: [
    {
      id: "build",
      status: "success",
      session: "new",
      max: null,
      stepRuns: [
        {
          seq: 0,
          stepId: "build",
          round: 0,
          looped: false,
          status: "success",
          target: { kind: "session", sessionId: "s-build" },
          item: null,
          answer: null,
          startedAt: "2026-12-18T10:15:00.000Z",
          endedAt: "2026-12-18T10:20:00.000Z",
        },
      ],
    },
    {
      id: "test",
      status: "running",
      session: null,
      max: 2,
      stepRuns: [
        {
          seq: 1,
          stepId: "test",
          round: 0,
          looped: true,
          status: "failed",
          target: { kind: "step", runId: "run-1", seq: 1 },
          item: null,
          answer: "fail",
          startedAt: "2026-12-18T10:20:00.000Z",
          endedAt: "2026-12-18T10:21:00.000Z",
        },
        {
          seq: 2,
          stepId: "test",
          round: 1,
          looped: true,
          status: "running",
          target: { kind: "step", runId: "run-1", seq: 2 },
          item: null,
          answer: null,
          startedAt: "2026-12-18T10:59:00.000Z",
          endedAt: null,
        },
      ],
    },
    { id: "ship", status: null, session: "new", max: null, stepRuns: [] },
  ],
};

const RUN: TaskRun = {
  taskId: TASK_ID,
  runId: "run-1",
  flowName: "ship",
  status: "running",
  stepIndex: 1,
  stepCount: 3,
  steps: STEPS.steps.flatMap((step) => step.stepRuns),
};

let FlowRunLine: typeof Component.FlowRunLine;

beforeEach(async () => {
  host.stepsOfRun.mockReset();
  host.stepsOfRun.mockResolvedValue(STEPS);
  host.runs.mockReset();
  host.runs.mockResolvedValue({
    runs: [
      {
        seq: 1,
        round: 0,
        ending: "code",
        exitCode: 1,
        startedAt: "2026-12-18T10:20:00.000Z",
        endedAt: "2026-12-18T10:20:48.000Z",
      },
    ],
  });
  host.author.mockReset();
  host.author.mockResolvedValue({
    id: "0190a4c0-0000-7000-8000-0000000000cc",
    name: "Alex",
  });
  vi.resetModules();
  ({ FlowRunLine } =
    await import("~/features/task-view/components/flow-run-line"));
});

function renderLine(run: TaskRun = RUN) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const rootRoute = createRootRoute({
    component: () => <FlowRunLine taskId={TASK_ID} run={run} now={NOW} />,
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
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
  expect(screen.getByRole("link", { name: "Open step" })).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/runs/run-1/steps/2`,
  );
  expect(screen.queryByRole("list", { name: "Steps" })).not.toBeInTheDocument();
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
    await screen.findByText("Started 45m ago by Alex (you) · base origin/main"),
  ).toBeVisible();
  const steps = await screen.findByRole("list", { name: "Steps" });
  const rows = within(steps).getAllByRole("listitem");
  expect(rows.map((row) => row.dataset.step)).toEqual([
    "build",
    "test",
    "ship",
  ]);
  expect(within(steps).getByText("Not reached")).toBeVisible();
  expect(within(steps).getByText("2 runs")).toBeVisible();
});

it("shows no token count for the run nor for any step, folded or unfolded", async () => {
  renderLine();
  const folded = await line();
  expect(folded).not.toHaveTextContent(/token/iu);

  await userEvent.click(folded);

  const steps = await screen.findByRole("list", { name: "Steps" });
  expect(steps).not.toHaveTextContent(/token/iu);
});

it("opens the log of each round of a step played more than once", async () => {
  renderLine();
  await userEvent.click(await line());

  const steps = await screen.findByRole("list", { name: "Steps" });
  const first = await within(steps).findByRole("link", { name: /Run 1/ });
  expect(first).toHaveAttribute("href", `/tasks/${TASK_ID}/runs/run-1/steps/1`);
  expect(within(first).getByText("exit 1 · 48s")).toBeVisible();
  expect(within(steps).getByRole("link", { name: /Run 2/ })).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/runs/run-1/steps/2`,
  );
});

it("says Done once the run succeeded, with no step to open", async () => {
  renderLine({ ...RUN, status: "success", stepIndex: 3 });

  const button = await line();
  expect(within(button).getByText("Done")).toBeVisible();
  expect(
    screen.queryByRole("link", { name: "Open step" }),
  ).not.toBeInTheDocument();
});

it("says where a failed run stopped", async () => {
  renderLine({ ...RUN, status: "failed" });

  expect(await within(await line()).findByText("Failed at test")).toBeVisible();
});

it("calls a run from the working tree a local version", async () => {
  host.stepsOfRun.mockResolvedValue({ ...STEPS, base: null });
  renderLine();
  await userEvent.click(await line());

  expect(
    await screen.findByText("Started 45m ago by Alex (you) · local version"),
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
    await screen.findByText("Started 45m ago by you · base origin/main"),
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
