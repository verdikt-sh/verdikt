import type {
  RestoreRun,
  ScriptRun,
  Task,
  TaskList,
  WorktreePresence,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { HeaderSlotProvider } from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { TaskWorkContainer } from "~/features/task-work/task-work.container";
import { taskListQuery } from "~/lib/host-queries";

type TaskInput = { taskId: string };
type WorktreeInput = { taskId: string; branch: string };

const host = vi.hoisted(() => ({
  restoreRun: vi.fn<(input: TaskInput) => Promise<unknown>>(),
  restoreWorktree: vi.fn<(input: WorktreeInput) => Promise<unknown>>(),
  worktreePresence: vi.fn<(input: TaskInput) => Promise<unknown>>(),
  get: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/notify", () => ({
  notify: () => undefined,
  notifySaveRefused: () => undefined,
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    team: { pickUp: () => new Promise(() => undefined) },
    task: {
      list: () => new Promise(() => undefined),
      create: () => new Promise(() => undefined),
      archived: () => new Promise(() => undefined),
      restoreRun: (input: TaskInput) => host.restoreRun(input),
      watchRestore: () => new Promise(() => undefined),
      restore: () => new Promise(() => undefined),
      restoreSettled: () => new Promise(() => undefined),
      retryWorktree: () => new Promise(() => undefined),
      restoreWorktree: (input: WorktreeInput) => host.restoreWorktree(input),
      worktreePresence: (input: TaskInput) => host.worktreePresence(input),
    },
    session: { restore: () => new Promise(() => undefined) },
    agentProvider: {
      list: () => Promise.resolve({ agents: AGENTS }),
      find: () => new Promise(() => undefined),
    },
    script: {
      get: (input: unknown) => host.get(input),
      watchRun: () => new Promise(() => undefined),
      run: () => new Promise(() => undefined),
      trust: () => new Promise(() => undefined),
      decline: () => new Promise(() => undefined),
      stop: () => Promise.resolve(null),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const PATH = "/Users/me/Verdikt/worktrees/platform/fix-the-login";
const SHOWN = "~/Verdikt/worktrees/platform/fix-the-login";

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
  state: "off",
};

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

function restoreRun(over: Partial<RestoreRun>): RestoreRun {
  return {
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
    ...over,
  };
}

function scriptRun(): ScriptRun {
  return {
    taskId: TASK_ID,
    script: "teardown",
    repoName: "platform",
    worktree: PATH,
    file: ".verdikt/teardown.sh",
    port: null,
    state: { status: "absent", question: null, runningSince: null, end: null },
    lines: [],
    dropped: 0,
    next: 0,
  };
}

beforeEach(() => {
  for (const call of Object.values(host)) call.mockReset();
  host.restoreRun.mockResolvedValue({ run: null, next: 0 });
  host.worktreePresence.mockResolvedValue(KEPT);
  host.get.mockResolvedValue(scriptRun());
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
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function openWork(list: TaskList) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, list);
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
          path: "/tasks/$taskId/work",
          component: () => <TaskWorkContainer shell={<p>The task shell</p>} />,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/sessions/$sessionId",
          component: () => <p>A session</p>,
        }),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK_ID}/work`],
    }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function missingScreen() {
  return screen.findByRole("alert", { name: "Missing worktree" });
}

it("shows the missing worktree in place of the screen of a task turned off", async () => {
  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const alert = await missingScreen();
  expect(
    within(alert).getByText("The worktree of this task is missing"),
  ).toBeVisible();
  expect(host.worktreePresence).toHaveBeenCalledWith({ taskId: TASK_ID });
});

it("shows the screen of today while the host has not said whether the worktree is there", async () => {
  host.worktreePresence.mockReturnValue(new Promise(() => undefined));

  openWork({
    tasks: [{ ...TASK, state: "on" }],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText("The task shell")).toBeInTheDocument();
});

it("shows the work of a task whose worktree is there", async () => {
  host.worktreePresence.mockResolvedValue(PRESENT);

  openWork({
    tasks: [{ ...TASK, state: "on" }],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText("The task shell")).toBeInTheDocument();
  await act(() => Promise.resolve());
  expect(
    screen.queryByRole("alert", { name: "Missing worktree" }),
  ).not.toBeInTheDocument();
});

it("says a worktree is being created, or failed, without asking whether it is there", async () => {
  openWork({
    tasks: [
      {
        ...TASK,
        worktree: {
          kind: "worktree",
          status: "creating",
          path: null,
          failure: null,
        },
      },
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText(/Creating the worktree/u)).toBeInTheDocument();
  await act(() => Promise.resolve());
  expect(host.worktreePresence).not.toHaveBeenCalled();
});

it("restores the worktree from its branch at the click, then shows its steps", async () => {
  host.restoreWorktree.mockResolvedValue({ task: TASK, sessionId: null });
  host.restoreRun
    .mockResolvedValueOnce({ run: null, next: 0 })
    .mockResolvedValue({ run: restoreRun({}), next: 1 });
  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(
    within(await missingScreen()).getByRole("button", { name: "Restore" }),
  );

  await vi.waitFor(() => {
    expect(host.restoreWorktree).toHaveBeenCalledWith({
      taskId: TASK_ID,
      branch: "kept",
    });
  });
  const status = await screen.findByRole("status", { name: "Restoring" });
  expect(within(status).getByText("Restoring the worktree")).toBeVisible();
});

it("brings the missing screen back, with a new worktree on the base, when the branch went missing under the restore", async () => {
  host.restoreRun.mockResolvedValue({
    run: restoreRun({
      failure: { cause: "branch-missing", detail: null },
    }),
    next: 2,
  });
  host.worktreePresence.mockResolvedValue(GONE);
  host.restoreWorktree.mockReturnValue(new Promise(() => undefined));
  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const alert = await missingScreen();
  fireEvent.click(
    within(alert).getByRole("button", { name: "New worktree on main" }),
  );

  await vi.waitFor(() => {
    expect(host.restoreWorktree).toHaveBeenCalledWith({
      taskId: TASK_ID,
      branch: "new-from-base",
    });
  });
});

it("brings the missing screen back when git refused the new branch", async () => {
  host.restoreRun.mockResolvedValue({
    run: restoreRun({
      kind: "new-worktree",
      failure: { cause: "branch-unavailable", detail: null },
    }),
    next: 2,
  });

  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await missingScreen()).toBeInTheDocument();
});

it("says why a restore of the worktree failed for any other cause", async () => {
  host.restoreRun.mockResolvedValue({
    run: restoreRun({
      failure: { cause: "branch-elsewhere", detail: "~/elsewhere" },
    }),
    next: 2,
  });

  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("Its branch is checked out at ~/elsewhere."),
  ).toBeInTheDocument();
  await act(() => Promise.resolve());
  expect(
    screen.queryByRole("alert", { name: "Missing worktree" }),
  ).not.toBeInTheDocument();
});

it("shows the failure, not the missing screen, once the worktree is back", async () => {
  host.restoreRun.mockResolvedValue({
    run: restoreRun({
      failure: { cause: "branch-missing", detail: null },
    }),
    next: 2,
  });
  host.worktreePresence.mockResolvedValue(PRESENT);

  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("Its branch no longer exists in the repository."),
  ).toBeInTheDocument();
});

it("starts a new worktree on the base again on Try again", async () => {
  host.restoreRun.mockResolvedValue({
    run: restoreRun({
      kind: "new-worktree",
      step: "launch",
      failure: { cause: "timed-out", detail: null },
    }),
    next: 2,
  });
  host.restoreWorktree.mockReturnValue(new Promise(() => undefined));
  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const status = await screen.findByRole("status", { name: "Restoring" });
  expect(within(status).getByText("Starting from main")).toBeVisible();
  fireEvent.click(within(status).getByRole("button", { name: "Try again" }));

  await vi.waitFor(() => {
    expect(host.restoreWorktree).toHaveBeenCalledWith({
      taskId: TASK_ID,
      branch: "new-from-base",
    });
  });
});

it("restores the worktree from its branch again on Try again", async () => {
  host.restoreRun.mockResolvedValue({
    run: restoreRun({
      step: "documents",
      failure: { cause: "unknown", detail: null },
    }),
    next: 2,
  });
  host.restoreWorktree.mockReturnValue(new Promise(() => undefined));
  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));

  await vi.waitFor(() => {
    expect(host.restoreWorktree).toHaveBeenCalledWith({
      taskId: TASK_ID,
      branch: "kept",
    });
  });
});
