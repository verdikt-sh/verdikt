import type { RestoreRun, Session, Task, WorktreePresence } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { HeaderSlotProvider } from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { TaskViewContainer } from "~/features/task-view/task-view.container";
import { serverQuery, taskListQuery } from "~/lib/host-queries";
import {
  taskViewSearchMiddlewares,
  validateTaskViewSearch,
} from "~/lib/task-view-search";

type TaskInput = { taskId: string };
type WorktreeInput = { taskId: string; branch: string };

const host = vi.hoisted(() => ({
  restoreRun: vi.fn<(input: TaskInput) => Promise<unknown>>(),
  restoreWorktree: vi.fn<(input: WorktreeInput) => Promise<unknown>>(),
  worktreePresence: vi.fn<(input: TaskInput) => Promise<unknown>>(),
  find: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/notify", () => ({
  notify: () => undefined,
  notifySaveRefused: () => undefined,
}));

const never = vi.hoisted(() => () => new Promise(() => undefined));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    automation: { list: never },
    cost: { ofTask: never },
    label: { tasks: never, used: never },
    team: { pickUp: () => new Promise(() => undefined) },
    task: {
      list: never,
      moveToOrganisation: never,
      create: never,
      archived: never,
      rename: never,
      turn: never,
      retryWorktree: never,
      restore: never,
      restoreSettled: never,
      watchRestore: never,
      restoreRun: (input: TaskInput) => host.restoreRun(input),
      restoreWorktree: (input: WorktreeInput) => host.restoreWorktree(input),
      worktreePresence: (input: TaskInput) => host.worktreePresence(input),
    },
    session: { restore: never },
    agentProvider: {
      list: () => Promise.resolve({ agents: AGENTS }),
      find: () => host.find(),
    },
    comment: {
      countOpen: () => Promise.resolve({ counts: [] }),
      listUnread: () => new Promise(() => undefined),
    },
    script: { get: never },
    checkpoint: {
      putBack: () => new Promise(() => undefined),
      putBackSeen: () => new Promise(() => undefined),
    },
    variant: {
      leftConflict: () => Promise.resolve(null),
      putBackMerge: never,
    },
    flow: {
      taskRuns: () => Promise.resolve({ runs: [] }),
      run: never,
      next: never,
      rerunStep: never,
    },
    server: { get: () => Promise.resolve({ connections: [], shown: null }) },
    sync: { status: never, listUnsent: never },
    preference: { get: never, set: never },
    document: {
      list: never,
      watchList: never,
      sharing: () => Promise.resolve({ items: [] }),
    },
    openIn: { list: never, openTask: never },
  };
  return {
    hostPlatform: "darwin",
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
    onShortcut: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const PATH = "/Users/me/Verdikt/worktrees/platform/fix-the-login";
const SHOWN = "~/Verdikt/worktrees/platform/fix-the-login";
const BLOCKED = "Needs a coding agent, and none is installed on this device.";

const TASK: Task = {
  id: TASK_ID,
  title: "Fix the login",
  orgId: null,
  pinned: false,
  pickedUp: null,
  sessions: [],
  repoName: "platform",
  branch: "verdikt/fix-the-login",
  worktree: { kind: "worktree", status: "ready", path: PATH, failure: null },
  state: "on",
};

const IDLE_SESSION: Session = {
  id: "0190a4c0-0000-7000-9000-000000000001",
  title: "Write the tests",
  status: "idle",
  markedUnread: false,
  state: "on",
  conversationMissing: false,
  agent: "claude",
  lastActiveAt: "2026-11-16T11:55:00.000Z",
};

const A_FEW_SECONDS_MS = 5000;

const KEPT: WorktreePresence = {
  kind: "missing",
  shown: SHOWN,
  branch: { name: "verdikt/fix-the-login", state: "kept", base: "main" },
};

const GONE: WorktreePresence = {
  kind: "missing",
  shown: SHOWN,
  branch: { name: "verdikt/fix-the-login", state: "gone", base: "main" },
};

const PRESENT: WorktreePresence = {
  kind: "present",
  shown: null,
  branch: null,
};

const LIVE_RUN: RestoreRun = {
  kind: "worktree",
  step: "worktree",
  failure: null,
  sessionId: null,
  worktree: {
    path: PATH,
    shown: SHOWN,
    branch: "verdikt/fix-the-login",
    base: "main",
  },
  documents: { count: null, folder: "docs" },
  port: null,
};

beforeEach(() => {
  for (const call of Object.values(host)) call.mockReset();
  host.restoreRun.mockResolvedValue({ run: null, next: 0 });
  host.worktreePresence.mockResolvedValue(KEPT);
  host.find.mockResolvedValue({
    installation: {
      agent: "Claude",
      path: "/usr/local/bin/claude",
      version: "2.1.0",
    },
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {
        return;
      }
      unobserve(): void {
        return;
      }
      disconnect(): void {
        return;
      }
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function openView(task: Task) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(serverQuery().queryKey, {
    connections: [],
    shown: null,
  });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [task],
    flowConversations: [],
    toolConversations: [],
  });
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <Outlet />
        </HeaderSlotProvider>
      </TooltipProvider>
    ),
  });
  const app = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    component: () => <Outlet />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/",
          validateSearch: validateTaskViewSearch,
          search: { middlewares: taskViewSearchMiddlewares },
          component: () => <TaskViewContainer question={null} />,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/work",
          component: () => <p>Work route</p>,
        }),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [`/tasks/${TASK_ID}`] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

async function settle(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
}

it("says the worktree is missing in place of the On and Turn off switch", async () => {
  openView(TASK);

  expect(await screen.findByText("Worktree missing")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument();
  expect(screen.queryByText("On")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Turn off" }),
  ).not.toBeInTheDocument();
  expect(host.worktreePresence).toHaveBeenCalledWith({ taskId: TASK_ID });
});

it("shows a task that is on but whose worktree is missing as off, as the sidebar does", async () => {
  openView({ ...TASK, sessions: [IDLE_SESSION] });

  expect(
    await screen.findByText("A new session turns the task back on."),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: /Write the tests/u }),
  ).toHaveTextContent(/^Off/u);
});

it("says nothing about turning back on while the worktree is there", async () => {
  host.worktreePresence.mockResolvedValue(PRESENT);
  openView({ ...TASK, sessions: [IDLE_SESSION] });

  expect(
    await screen.findByRole("button", { name: "Turn off" }),
  ).toBeInTheDocument();
  await settle();
  expect(
    screen.queryByText("A new session turns the task back on."),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: /Write the tests/u }),
  ).toHaveTextContent(/^On/u);
});

it("shows the worktree missing once its folder leaves the disk while the task stays open, and leaves it once the folder is back", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  host.worktreePresence.mockResolvedValue(PRESENT);
  openView(TASK);

  expect(
    await screen.findByRole("button", { name: "Turn off" }),
  ).toBeInTheDocument();

  host.worktreePresence.mockResolvedValue(GONE);
  await act(() => vi.advanceTimersByTimeAsync(A_FEW_SECONDS_MS));

  expect(screen.getByText("Worktree missing")).toBeInTheDocument();

  host.worktreePresence.mockResolvedValue(PRESENT);
  await act(() => vi.advanceTimersByTimeAsync(A_FEW_SECONDS_MS));

  expect(screen.getByRole("button", { name: "Turn off" })).toBeInTheDocument();
  expect(screen.queryByText("Worktree missing")).not.toBeInTheDocument();
});

it("keeps the switch while the worktree is there", async () => {
  host.worktreePresence.mockResolvedValue(PRESENT);
  openView(TASK);

  expect(
    await screen.findByRole("button", { name: "Turn off" }),
  ).toBeInTheDocument();
  await settle();
  expect(screen.queryByText("Worktree missing")).not.toBeInTheDocument();
});

it("shows the switch without waiting for the answer", async () => {
  host.worktreePresence.mockReturnValue(new Promise(() => undefined));
  openView(TASK);

  expect(
    await screen.findByRole("button", { name: "Turn off" }),
  ).toBeInTheDocument();
});

it("asks nothing while the worktree is not ready", async () => {
  openView({
    ...TASK,
    branch: null,
    worktree: {
      kind: "worktree",
      status: "creating",
      path: null,
      failure: null,
    },
  });

  await settle();
  expect(host.worktreePresence).not.toHaveBeenCalled();
  expect(host.restoreRun).not.toHaveBeenCalled();
});

it.each([
  { state: "kept", presence: KEPT, label: "Restore", branch: "kept" },
  {
    state: "gone",
    presence: GONE,
    label: "New worktree on main",
    branch: "new-from-base",
  },
])(
  "restores the worktree with the branch of the choice when the branch is $state",
  async ({ presence, label, branch }) => {
    host.worktreePresence.mockResolvedValue(presence);
    host.restoreWorktree.mockReturnValue(new Promise(() => undefined));
    openView(TASK);

    fireEvent.click(await screen.findByRole("button", { name: label }));

    await vi.waitFor(() => {
      expect(host.restoreWorktree).toHaveBeenCalledExactlyOnceWith({
        taskId: TASK_ID,
        branch,
      });
    });
  },
);

it("greys the button out when Claude Code is not installed, and restores nothing", async () => {
  host.find.mockResolvedValue({ installation: null });
  openView(TASK);

  const button = await screen.findByRole("button", { name: "Restore" });
  await vi.waitFor(() => {
    expect(button).toHaveAttribute("aria-disabled", "true");
  });
  act(() => {
    button.focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(BLOCKED);
  fireEvent.click(button);
  await settle();
  expect(host.restoreWorktree).not.toHaveBeenCalled();
});

it("shows neither the switch nor the missing worktree while a restore runs", async () => {
  host.worktreePresence.mockResolvedValue(PRESENT);
  host.restoreRun.mockResolvedValue({ run: LIVE_RUN, next: 1 });
  openView({ ...TASK, state: "off" });

  await vi.waitFor(() => {
    expect(host.restoreRun).toHaveBeenCalledWith({ taskId: TASK_ID });
  });
  await settle();
  expect(
    screen.queryByRole("button", { name: "Turn on" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText("Worktree missing")).not.toBeInTheDocument();
});

it("reads no restore of a task that is on", async () => {
  host.worktreePresence.mockResolvedValue(PRESENT);
  openView(TASK);

  expect(
    await screen.findByRole("button", { name: "Turn off" }),
  ).toBeInTheDocument();
  await settle();
  expect(host.restoreRun).not.toHaveBeenCalled();
});
