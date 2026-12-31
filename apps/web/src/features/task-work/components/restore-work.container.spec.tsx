import type {
  RestoreRun,
  RestoreRunSnapshot,
  ScriptRun,
  Task,
  TaskList,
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
import { TaskWorkContainer } from "~/features/task-work/task-work.container";
import { taskListQuery } from "~/lib/host-queries";

type TaskInput = { taskId: string };

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  restoreRun: vi.fn<(input: TaskInput) => Promise<unknown>>(),
  watchRestore: vi.fn<(input: unknown) => Promise<AsyncIterable<unknown>>>(),
  restore: vi.fn<(input: TaskInput) => Promise<unknown>>(),
  restoreSettled: vi.fn<(input: TaskInput) => Promise<unknown>>(),
  get: vi.fn<(input: unknown) => Promise<unknown>>(),
  watchRun: vi.fn<(input: unknown) => Promise<AsyncIterable<unknown>>>(),
  notify: vi.fn<(code: string) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifySaveRefused: () => undefined,
    notifyFailure: failureNoticeOn(host.notify),
  };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    team: {
      pickUp: () => new Promise(() => undefined),
      documentPath: () => Promise.resolve({ path: null }),
    },
    automation: { archived: {}, archivedRuns: {} },
    task: {
      list: () => host.list(),
      create: () => host.list(),
      archived: () => new Promise(() => undefined),
      restoreRun: (input: TaskInput) => host.restoreRun(input),
      watchRestore: (input: unknown) => host.watchRestore(input),
      restore: (input: TaskInput) => host.restore(input),
      restoreSettled: (input: TaskInput) => host.restoreSettled(input),
      retryWorktree: () => new Promise(() => undefined),
      restoreWorktree: () => new Promise(() => undefined),
      worktreePresence: () => new Promise(() => undefined),
    },
    session: { restore: () => new Promise(() => undefined) },
    agentProvider: {
      list: () => Promise.resolve({ agents: AGENTS }),
      find: () => new Promise(() => undefined),
    },
    script: {
      get: (input: unknown) => host.get(input),
      watchRun: (input: unknown) => host.watchRun(input),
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

const TASK: Task = {
  id: TASK_ID,
  title: "Fix the login",
  orgId: null,
  pinned: false,
  pickedUp: null,
  sessions: [],
  repoName: "platform",
  branch: "fix-the-login",
  worktree: { kind: "worktree", status: "ready", path: PATH, failure: null },
  state: "on",
};

function restoreRun(over: Partial<RestoreRun>): RestoreRun {
  return {
    kind: "task",
    step: "worktree",
    failure: null,
    sessionId: null,
    worktree: {
      path: PATH,
      shown: "~/Verdikt/worktrees/platform/fix-the-login",
      branch: "fix-the-login",
      base: null,
    },
    documents: { count: 2, folder: "docs" },
    port: 4310,
    ...over,
  };
}

function scriptRun(state: Partial<ScriptRun["state"]>): ScriptRun {
  return {
    taskId: TASK_ID,
    script: "launch",
    repoName: "platform",
    worktree: PATH,
    file: ".verdikt/launch.sh",
    port: 4310,
    state: {
      status: "passed",
      question: null,
      runningSince: null,
      end: null,
      ...state,
    },
    lines: [],
    dropped: 0,
    next: 0,
  };
}

function stream<Sent>(): {
  send: (sent: Sent) => void;
  iterable: AsyncIterable<Sent>;
} {
  const queue: Sent[] = [];
  let wake: (() => void) | null = null;
  return {
    send: (sent) => {
      queue.push(sent);
      wake?.();
    },
    iterable: {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          const next = queue.shift();
          if (next === undefined) {
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
          } else {
            yield next;
          }
        }
      },
    },
  };
}

beforeEach(() => {
  for (const call of Object.values(host)) call.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  host.watchRestore.mockReturnValue(new Promise(() => undefined));
  host.restoreSettled.mockReturnValue(new Promise(() => undefined));
  host.get.mockResolvedValue(scriptRun({ status: "passed" }));
  host.watchRun.mockReturnValue(new Promise(() => undefined));
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function openWork(list: TaskList) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, list);
  const rootRoute = createRootRoute({
    component: () => (
      <HeaderSlotProvider>
        <Outlet />
      </HeaderSlotProvider>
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

function stepStates(): (string | undefined)[] {
  return within(screen.getByRole("status", { name: "Restoring" }))
    .getAllByRole("listitem")
    .map((item) => item.dataset.state);
}

it("shows the steps of a restore under way, and follows them from the host", async () => {
  const snapshots = stream<RestoreRunSnapshot>();
  host.restoreRun.mockResolvedValue({ run: restoreRun({}), next: 1 });
  host.watchRestore.mockResolvedValue(snapshots.iterable);

  openWork({
    tasks: [{ ...TASK, state: "off" }],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByRole("status", { name: "Restoring" }),
  ).toBeInTheDocument();
  expect(stepStates()).toEqual(["now", "next", "next", "next"]);
  expect(screen.getByText("Recreating the worktree…")).toBeInTheDocument();
  expect(host.watchRestore).toHaveBeenCalledWith({
    taskId: TASK_ID,
    after: 1,
  });

  snapshots.send({ run: restoreRun({ step: "documents" }), next: 2 });

  await vi.waitFor(() => {
    expect(stepStates()).toEqual(["done", "now", "next", "next"]);
  });
  expect(screen.getByText("Worktree recreated")).toBeInTheDocument();
});

it("shows the log of launch under its step while launch runs", async () => {
  host.restoreRun.mockResolvedValue({
    run: restoreRun({ step: "launch" }),
    next: 3,
  });
  host.get.mockResolvedValue(scriptRun({ status: "running" }));

  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const status = await screen.findByRole("status", { name: "Restoring" });
  expect(await within(status).findByRole("log")).toBeInTheDocument();
  expect(stepStates()).toEqual(["done", "done", "now", "next"]);
});

it("names the port launch runs with when the restore does not know it yet", async () => {
  host.restoreRun.mockResolvedValue({
    run: restoreRun({ step: "launch", port: null }),
    next: 3,
  });
  host.get.mockResolvedValue(scriptRun({ status: "running" }));

  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const status = await screen.findByRole("status", { name: "Restoring" });
  expect(
    await within(status).findByText(".verdikt/launch.sh · VERDIKT_PORT=4310"),
  ).toBeInTheDocument();
});

it("keeps the steps on screen, with no log, once launch has passed and the conversation is not resumed yet", async () => {
  host.restoreRun.mockResolvedValue({
    run: restoreRun({ step: "launch" }),
    next: 3,
  });

  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const status = await screen.findByRole("status", { name: "Restoring" });
  await vi.waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });
  await act(() => Promise.resolve());
  expect(stepStates()).toEqual(["done", "done", "now", "next"]);
  expect(within(status).queryByRole("log")).not.toBeInTheDocument();
  expect(screen.queryByText("The task shell")).not.toBeInTheDocument();
});

it("hands the screen to launch while it waits for the user to trust it", async () => {
  host.restoreRun.mockResolvedValue({
    run: restoreRun({ step: "launch" }),
    next: 3,
  });
  host.get.mockResolvedValue(
    scriptRun({
      status: "waiting",
      question: {
        kind: "first",
        fingerprint: "abc",
        lineCount: 1,
        content: "pnpm install\n",
        diff: null,
      },
    }),
  );

  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  await vi.waitFor(() => {
    expect(host.restoreRun).toHaveBeenCalled();
  });
  await act(() => Promise.resolve());

  expect(
    await screen.findByRole("button", { name: /Trust and run/u }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("status", { name: "Restoring" }),
  ).not.toBeInTheDocument();
});

it("shows the task's shell once the restore is over", async () => {
  const snapshots = stream<RestoreRunSnapshot>();
  host.restoreRun.mockResolvedValue({
    run: restoreRun({ step: "resume" }),
    next: 4,
  });
  host.watchRestore.mockResolvedValue(snapshots.iterable);
  host.list.mockResolvedValue({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  openWork({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  await screen.findByRole("status", { name: "Restoring" });

  snapshots.send({ run: null, next: 5 });

  expect(await screen.findByText("The task shell")).toBeInTheDocument();
  expect(
    screen.queryByRole("status", { name: "Restoring" }),
  ).not.toBeInTheDocument();
});

it("says why a restore stopped, and restores again on Try again", async () => {
  host.restoreRun.mockResolvedValue({
    run: restoreRun({
      step: "worktree",
      failure: { cause: "branch-missing", detail: null },
    }),
    next: 2,
  });
  host.restore.mockReturnValue(new Promise(() => undefined));

  openWork({
    tasks: [{ ...TASK, state: "off" }],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("Its branch no longer exists in the repository."),
  ).toBeInTheDocument();
  expect(stepStates()).toEqual(["failed", "next", "next", "next"]);
  expect(host.watchRestore).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  await vi.waitFor(() => {
    expect(host.restore).toHaveBeenCalledWith({ taskId: TASK_ID });
  });
});
