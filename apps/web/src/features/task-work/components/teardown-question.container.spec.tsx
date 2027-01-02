import type { ScriptRun, Task, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TeardownQuestionContainer } from "~/features/task-work/teardown-question.container";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  get: vi.fn<(input: unknown) => Promise<unknown>>(),
  trust: vi.fn<(input: unknown) => Promise<unknown>>(),
  decline: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    team: { pickUp: () => new Promise(() => undefined) },
    task: {
      list: () => new Promise(() => undefined),
      create: () => new Promise(() => undefined),
    },
    script: {
      get: (input: unknown) => host.get(input),
      run: () => new Promise(() => undefined),
      trust: (input: unknown) => host.trust(input),
      decline: (input: unknown) => host.decline(input),
      stop: () => Promise.resolve(null),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

const QUESTION = {
  kind: "first" as const,
  fingerprint: "abc",
  lineCount: 1,
  content: "docker compose down\n",
  diff: null,
};

function task(state: Task["state"]): Task {
  return {
    id: TASK_ID,
    title: "Fix the login",
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "platform",
    branch: "ada/fix-the-login",
    worktree: {
      kind: "worktree",
      status: "ready",
      path: "/Users/me/Verdikt/worktrees/platform/fix-the-login",
      failure: null,
    },
    state,
  };
}

function teardown(state: Partial<ScriptRun["state"]>): ScriptRun {
  return {
    taskId: TASK_ID,
    script: "teardown",
    repoName: "platform",
    worktree: "~/Verdikt/worktrees/platform/fix-the-login",
    file: ".verdikt/teardown.sh",
    port: 4300,
    state: {
      status: "waiting",
      question: QUESTION,
      runningSince: null,
      end: null,
      ...state,
    },
    lines: [],
    dropped: 0,
    next: 0,
  };
}

beforeEach(() => {
  for (const call of Object.values(host)) call.mockReset();
  host.get.mockResolvedValue(teardown({}));
});

afterEach(() => {
  vi.restoreAllMocks();
});

function openView(list: TaskList) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, list);
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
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
          component: () => (
            <>
              <p>The task view</p>
              <TeardownQuestionContainer />
            </>
          ),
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

it("asks nothing and reads nothing for a task that is on", async () => {
  openView({
    tasks: [task("on")],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText("The task view")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(host.get).not.toHaveBeenCalled();
});

it("asks to trust the teardown of a task that is off, and trusts the bytes shown", async () => {
  host.trust.mockResolvedValue(teardown({ status: "passed", question: null }));
  openView({
    tasks: [task("off")],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(
    await screen.findByRole("button", { name: /Trust and run/u }),
  );

  await vi.waitFor(() => {
    expect(host.trust).toHaveBeenCalledWith({
      taskId: TASK_ID,
      script: "teardown",
      fingerprint: "abc",
    });
  });
  expect(host.get).toHaveBeenCalledWith({
    taskId: TASK_ID,
    script: "teardown",
  });
  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

it("declines the teardown of a task that is off, and closes the question", async () => {
  host.decline.mockResolvedValue(
    teardown({ status: "declined", question: null }),
  );
  openView({
    tasks: [task("off")],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  fireEvent.click(await screen.findByRole("button", { name: "Don't run" }));

  await vi.waitFor(() => {
    expect(host.decline).toHaveBeenCalledWith({
      taskId: TASK_ID,
      script: "teardown",
    });
  });
  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

it.each([/Trust and run/u, "Don't run"])(
  "closes the question on %s before the host answers",
  async (name) => {
    host.trust.mockReturnValue(new Promise(() => undefined));
    host.decline.mockReturnValue(new Promise(() => undefined));
    openView({
      tasks: [task("off")],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });

    fireEvent.click(await screen.findByRole("button", { name }));

    await vi.waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  },
);

it("asks nothing when teardown has nothing to ask", async () => {
  host.get.mockResolvedValue(teardown({ status: "absent", question: null }));
  openView({
    tasks: [task("off")],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  await vi.waitFor(() => {
    expect(host.get).toHaveBeenCalled();
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
