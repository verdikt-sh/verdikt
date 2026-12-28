import type { PreparedStart, RunAgainView, TaskRun } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { SAME_LABELS } from "~/__tests__/run-again";
import { RunMenu } from "~/features/sidebar/components/run-menu";
import { validateTaskViewSearch } from "~/lib/task-view-search";

const host = vi.hoisted(() => ({
  runAgainView:
    vi.fn<
      (input: { runId: string; from?: unknown }) => Promise<RunAgainView>
    >(),
  prepareAgain: vi.fn<(input: unknown) => Promise<PreparedStart>>(),
  runAgain: vi.fn<(input: unknown) => Promise<{ target: null }>>(),
  pauseRun:
    vi.fn<(input: { runId: string }) => Promise<{ handled: boolean }>>(),
  resumeRun: vi.fn<(input: { runId: string }) => Promise<{ target: null }>>(),
  stopRun: vi.fn<(input: { runId: string }) => Promise<{ handled: boolean }>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ flow: host });
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

const AGAIN: RunAgainView = {
  runId: "run-1",
  taskId: TASK_ID,
  flowId: "project:/code:ship",
  flowName: "ship",
  number: 2,
  from: "worktree",
  level: "project",
  source: { kind: "worktree" },
  commitBefore: null,
  commitAfter: null,
  refused: null,
  rows: [],
  flowGone: false,
  unchanged: false,
  changed: true,
  ...SAME_LABELS,
  inWorktree: true,
  code: null,
  ab: null,
};

function run(over: Partial<TaskRun> = {}): TaskRun {
  return {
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
    steps: [],
    ...over,
  };
}

async function openMenu(shown: TaskRun) {
  const rootRoute = createRootRoute({
    component: () => (
      <RunMenu
        point={{ key: "run:t/r", x: 40, y: 80 }}
        run={shown}
        onClose={vi.fn()}
      />
    ),
  });
  const taskRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks/$taskId",
    validateSearch: validateTaskViewSearch,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([taskRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("menu");
  return router;
}

function labels(): (string | null)[] {
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.runAgainView.mockResolvedValue(AGAIN);
  host.pauseRun.mockResolvedValue({ handled: true });
  host.resumeRun.mockResolvedValue({ target: null });
  host.stopRun.mockResolvedValue({ handled: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("opens, pauses or stops a flow that runs", async () => {
  await openMenu(run());

  expect(labels()).toEqual(["Open flow", "Pause flow", "Stop flow…"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Pause flow" }));

  await vi.waitFor(() => {
    expect(host.pauseRun).toHaveBeenCalledExactlyOnceWith({ runId: "run-1" });
  });
});

it("resumes a paused flow in place of pausing it", async () => {
  await openMenu(
    run({ status: "waiting", stop: { kind: "paused" }, paused: true }),
  );

  expect(labels()).toEqual(["Open flow", "Resume flow", "Stop flow…"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Resume flow" }));

  await vi.waitFor(() => {
    expect(host.resumeRun).toHaveBeenCalledExactlyOnceWith({ runId: "run-1" });
  });
});

it.each(["success", "canceled", "failed"] as const)(
  "runs a flow that ended as %s again, and offers neither pause nor stop",
  async (status) => {
    await openMenu(run({ status }));

    await vi.waitFor(() => {
      expect(labels()).toEqual([
        "Open flow",
        "Run again with the modified flow…",
      ]);
    });
    fireEvent.click(
      screen.getByRole("menuitem", {
        name: "Run again with the modified flow…",
      }),
    );

    expect(await screen.findByRole("dialog")).toHaveTextContent("Run again");
  },
);

it("greys the run again of a flow nothing changed, with the reason under it", async () => {
  host.runAgainView.mockReset();
  host.runAgainView.mockResolvedValue({
    ...AGAIN,
    changed: false,
    unchanged: true,
  });
  await openMenu(run({ status: "success" }));

  expect(
    await screen.findByText("The flow has not changed since this run"),
  ).toBeInTheDocument();
  expect(host.runAgainView).toHaveBeenCalledExactlyOnceWith({
    runId: "run-1",
    from: "worktree",
  });
  const item = screen.getByRole("menuitem", {
    name: /^Run again with the modified flow/u,
  });
  expect(item).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(item);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("asks before it stops a flow", async () => {
  await openMenu(run());

  fireEvent.click(screen.getByRole("menuitem", { name: "Stop flow…" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent("Stop /ship?");
  expect(host.stopRun).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Stop flow" }));

  await vi.waitFor(() => {
    expect(host.stopRun).toHaveBeenCalledExactlyOnceWith({ runId: "run-1" });
  });
});

it("opens the task with the flow unfolded on its graph", async () => {
  const router = await openMenu(run());

  fireEvent.click(screen.getByRole("menuitem", { name: "Open flow" }));

  await vi.waitFor(() => {
    expect(router.state.location).toMatchObject({
      pathname: `/tasks/${TASK_ID}`,
      search: { graph: true },
    });
  });
});

const TO_NOVA = {
  ...AGAIN,
  rows: [
    { stepId: "collect", kept: true, reason: "unchanged" },
    { stepId: "send", kept: false, reason: "changed" },
  ],
  otherLabels: [
    { key: "client", own: "acme", task: "nova", needsOwnTask: false },
  ],
} satisfies RunAgainView;

async function startAgain(view: RunAgainView): Promise<void> {
  host.runAgainView.mockResolvedValue(view);
  await openMenu(run({ status: "success" }));
  fireEvent.click(
    await screen.findByRole("menuitem", {
      name: "Run again with the modified flow…",
    }),
  );
  const start = await screen.findByRole("button", { name: "Start run 2" });
  await vi.waitFor(() => {
    expect(start).toBeEnabled();
  });
  fireEvent.click(start);
}

it("asks before a run for another client goes on with the one of the task", async () => {
  host.prepareAgain.mockRejectedValue(new Error("not read"));
  await startAgain(TO_NOVA);

  const question = await screen.findByRole("dialog", {
    name: "Run /ship again with this task's client?",
  });
  expect(question).toHaveTextContent(
    "The steps it keeps were done for acme. A new task starts from the first step and runs the flow without the changes made here.",
  );
  expect(host.prepareAgain).not.toHaveBeenCalled();
  fireEvent.click(
    within(question).getByRole("button", { name: /^Run again with nova/u }),
  );

  await vi.waitFor(() => {
    expect(host.prepareAgain).toHaveBeenCalledOnce();
  });
});

it("starts nothing when the question on the client is canceled", async () => {
  await startAgain(TO_NOVA);

  const question = await screen.findByRole("dialog", {
    name: /this task's client/u,
  });
  fireEvent.click(within(question).getByRole("button", { name: "Cancel" }));

  await vi.waitFor(() => {
    expect(question).not.toBeInTheDocument();
  });
  expect(host.prepareAgain).not.toHaveBeenCalled();
});

it("offers only a new task when a label needs one", async () => {
  await startAgain({
    ...TO_NOVA,
    otherLabels: [
      ...TO_NOVA.otherLabels,
      { key: "project", own: "audit", task: "mine", needsOwnTask: true },
    ],
  });

  const question = await screen.findByRole("dialog", {
    name: "/ship needs a task of its own",
  });
  expect(question).toHaveTextContent("project");
  expect(question).not.toHaveTextContent("client");
  fireEvent.click(
    within(question).getByRole("button", { name: /^Start in a new task/u }),
  );

  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.prepareAgain).not.toHaveBeenCalled();
});
