import { ORPCError } from "@orpc/client";
import type { ScriptRun, ScriptRunChange, Task, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TaskWorkContainer } from "~/features/task-work/task-work.container";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  get: vi.fn<(input: unknown) => Promise<unknown>>(),
  watchRun: vi.fn<(input: unknown) => Promise<AsyncIterable<unknown>>>(),
  run: vi.fn<(input: unknown) => Promise<unknown>>(),
  trust: vi.fn<(input: unknown) => Promise<unknown>>(),
  decline: vi.fn<(input: unknown) => Promise<unknown>>(),
  stop: vi.fn<(input: unknown) => Promise<unknown>>(),
  notify: vi.fn<(code: string) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    automation: { list: () => new Promise(() => undefined) },
    server: { get: () => new Promise(() => undefined) },
    team: { pickUp: () => new Promise(() => undefined) },
    task: {
      list: () => host.list(),
      create: () => host.list(),
      restoreRun: () => Promise.resolve({ run: null, next: 0 }),
      restore: () => new Promise(() => undefined),
      restoreSettled: () => new Promise(() => undefined),
      restoreWorktree: () => new Promise(() => undefined),
      retryWorktree: () => new Promise(() => undefined),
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
      run: (input: unknown) => host.run(input),
      trust: (input: unknown) => host.trust(input),
      decline: (input: unknown) => host.decline(input),
      stop: (input: unknown) => host.stop(input),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

const READY = {
  kind: "worktree" as const,
  status: "ready" as const,
  path: "/Users/me/Verdikt/worktrees/platform/fix-the-login",
  failure: null,
};

function task(worktree: Task["worktree"], branch: string | null = null): Task {
  return {
    id: TASK_ID,
    title: "Fix the login",
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "platform",
    branch,
    worktree,
    state: "on",
  };
}

function scriptRun(
  state: Partial<ScriptRun["state"]>,
  over: Partial<ScriptRun> = {},
): ScriptRun {
  return {
    taskId: TASK_ID,
    script: "launch",
    repoName: "platform",
    worktree: "~/Verdikt/worktrees/platform/fix-the-login",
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
    ...over,
  };
}

async function* changes(...sent: ScriptRunChange[]) {
  for (const change of sent) {
    yield await Promise.resolve(change);
  }
}

beforeEach(() => {
  for (const call of Object.values(host)) call.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  host.get.mockResolvedValue(scriptRun({ status: "passed" }));
  host.watchRun.mockResolvedValue(changes());
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function openWork(list: TaskList | null, taskId = TASK_ID) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (list !== null) {
    queryClient.setQueryData(taskListQuery().queryKey, list);
  }
  const rootRoute = createRootRoute({
    component: () => (
      <HeaderSlotProvider>
        <header>
          <HeaderSlot name="title" />
        </header>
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
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId",
          component: () => <p>The task view</p>,
        }),
        createRoute({ getParentRoute: () => app, path: "/" }),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${taskId}/work`],
    }),
  });
  await router.load();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

it("heads the route with the task's title, which opens the task", async () => {
  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const title = within(screen.getByRole("banner")).getByRole("link", {
    name: "Fix the login",
  });
  expect(title).toHaveAttribute("title", "Open the task: Fix the login");
  fireEvent.click(title);
  expect(await screen.findByText("The task view")).toBeInTheDocument();
});

it("says the worktree is being created", async () => {
  await openWork({
    tasks: [
      task({ kind: "worktree", status: "creating", path: null, failure: null }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(screen.getByText("Creating the worktree…")).toBeInTheDocument();
});

it("shows the task's shell once launch passed", async () => {
  await openWork({
    tasks: [task(READY, "ada/fix-the-login")],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText("The task shell")).toBeInTheDocument();
  expect(host.get).toHaveBeenCalledWith({ taskId: TASK_ID, script: "launch" });
});

it("shows the task's shell when the repo has no launch.sh", async () => {
  host.get.mockResolvedValue(scriptRun({ status: "absent" }));

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText("The task shell")).toBeInTheDocument();
});

it("waits while launch is starting", async () => {
  host.get.mockResolvedValue(scriptRun({ status: "starting" }));
  host.watchRun.mockReturnValue(new Promise(() => undefined));

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  await vi.waitFor(() => {
    expect(host.watchRun).toHaveBeenCalledWith({
      taskId: TASK_ID,
      script: "launch",
      after: 0,
    });
  });
  expect(
    await screen.findByRole("status", { name: "Loading" }),
  ).toBeInTheDocument();
});

it("asks to trust a new launch.sh behind the screen that waits for it, and trusts the bytes shown", async () => {
  const question = {
    kind: "first" as const,
    fingerprint: "abc",
    lineCount: 1,
    content: "pnpm install\n",
    diff: null,
  };
  host.get.mockResolvedValue(scriptRun({ status: "waiting", question }));
  host.trust.mockResolvedValue(scriptRun({ status: "running" }));

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  fireEvent.click(
    await screen.findByRole("button", { name: /Trust and run/u }),
  );

  expect(
    screen.getByText("Waiting for your decision on launch.sh"),
  ).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(host.trust).toHaveBeenCalledWith({
      taskId: TASK_ID,
      script: "launch",
      fingerprint: "abc",
    });
  });
  expect(await screen.findByRole("log")).toBeInTheDocument();
});

it("reads launch.sh again, without saying it did not run, when the run waits on a question the host no longer has", async () => {
  host.get.mockResolvedValue(scriptRun({ status: "waiting", question: null }));
  const answer = Promise.withResolvers<ScriptRun>();
  host.run.mockReturnValue(answer.promise);

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  await vi.waitFor(() => {
    expect(host.run).toHaveBeenCalledWith({
      taskId: TASK_ID,
      script: "launch",
    });
  });
  expect(
    await screen.findByRole("status", { name: "Loading" }),
  ).toBeInTheDocument();
  expect(screen.queryByText(/did not run/u)).not.toBeInTheDocument();
  answer.resolve(scriptRun({ status: "absent" }));
  expect(await screen.findByText("The task shell")).toBeInTheDocument();
  expect(host.run).toHaveBeenCalledOnce();
});

it("declines from the question, and says launch did not run, with the way to review it", async () => {
  const question = {
    kind: "first" as const,
    fingerprint: "abc",
    lineCount: 1,
    content: "pnpm install\n",
    diff: null,
  };
  host.get.mockResolvedValue(scriptRun({ status: "waiting", question }));
  host.decline.mockResolvedValue(scriptRun({ status: "declined" }));
  host.run.mockResolvedValue(scriptRun({ status: "waiting", question }));

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  fireEvent.click(await screen.findByRole("button", { name: "Don't run" }));

  expect(
    await screen.findByText("launch did not run, so the agent has not started"),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("region", { name: "Scripts not run" }),
  ).toHaveTextContent(
    "You chose not to run platform/.verdikt/launch.sh. Nothing ran. The worktree is ready at ~/Verdikt/worktrees/platform/fix-the-login.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Review the script" }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
});

const QUESTION = {
  kind: "first" as const,
  fingerprint: "abc",
  lineCount: 1,
  content: "pnpm install\n",
  diff: null,
};

it("closes the question and waits for launch as soon as it is trusted, before the host answers", async () => {
  host.get.mockResolvedValue(
    scriptRun({ status: "waiting", question: QUESTION }),
  );
  host.trust.mockReturnValue(new Promise(() => undefined));

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  fireEvent.click(
    await screen.findByRole("button", { name: /Trust and run/u }),
  );

  expect(
    await screen.findByRole("status", { name: "Loading" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("asks again when the host refuses the trust, and says why", async () => {
  host.get.mockResolvedValue(
    scriptRun({ status: "waiting", question: QUESTION }),
  );
  const answer = Promise.withResolvers<ScriptRun>();
  host.trust.mockReturnValue(answer.promise);
  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  fireEvent.click(
    await screen.findByRole("button", { name: /Trust and run/u }),
  );
  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  answer.reject(new ORPCError("SCRIPT.WORKTREE_NOT_READY"));

  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  expect(host.notify).toHaveBeenCalledWith("SCRIPT.WORKTREE_NOT_READY");
});

it("says launch did not run as soon as it is declined, before the host answers", async () => {
  host.get.mockResolvedValue(
    scriptRun({ status: "waiting", question: QUESTION }),
  );
  host.decline.mockReturnValue(new Promise(() => undefined));

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  fireEvent.click(await screen.findByRole("button", { name: "Don't run" }));

  expect(
    await screen.findByText("launch did not run, so the agent has not started"),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("shows a script asked to run again as under way until the host answers, and asks once", async () => {
  host.get.mockResolvedValue(
    scriptRun({
      status: "failed",
      end: {
        failure: "exit",
        exitCode: 3,
        signal: null,
        startedAt: "2026-11-15T10:00:00.000Z",
        endedAt: "2026-11-15T10:00:01.500Z",
        pathSeen: null,
      },
    }),
  );
  host.run.mockReturnValue(new Promise(() => undefined));
  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const again = await screen.findByRole("button", { name: "Run again" });

  fireEvent.click(again);

  await vi.waitFor(() => {
    expect(again).toHaveAttribute("aria-busy", "true");
  });
  fireEvent.click(again);
  expect(host.run).toHaveBeenCalledOnce();
  expect(screen.getByRole("log")).toBeInTheDocument();
});

it("shows the review of a declined script as under way until the host answers", async () => {
  host.get.mockResolvedValue(scriptRun({ status: "declined" }));
  host.run.mockReturnValue(new Promise(() => undefined));
  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const review = await screen.findByRole("button", {
    name: "Review the script",
  });

  fireEvent.click(review);

  await vi.waitFor(() => {
    expect(review).toHaveAttribute("aria-busy", "true");
  });
});

it("shows the log of a failed launch, says the agent has not started, and runs it again", async () => {
  host.get.mockResolvedValue(
    scriptRun(
      {
        status: "failed",
        end: {
          failure: "exit",
          exitCode: 3,
          signal: null,
          startedAt: "2026-11-15T10:00:00.000Z",
          endedAt: "2026-11-15T10:00:01.500Z",
          pathSeen: null,
        },
      },
      { lines: [{ n: 0, stream: "err", text: "port taken" }], next: 1 },
    ),
  );
  host.run.mockResolvedValue(scriptRun({ status: "running" }));

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "launch failed, so the agent has not started. Fix the script or what it needs, then run it again.",
  );
  expect(screen.getByRole("log")).toHaveTextContent(
    "launch.sh exited with code 3 after 1.5s",
  );
  fireEvent.click(screen.getByRole("button", { name: "Run again" }));
  expect(
    await screen.findByText(
      "Running launch.sh. The agent starts when it passes.",
    ),
  ).toBeInTheDocument();
});

it("says after ten minutes that launch.sh is still running, and stops it", async () => {
  const runningSince = new Date(Date.now() - 11 * 60_000).toISOString();
  host.get.mockResolvedValue(scriptRun({ status: "running", runningSince }));
  host.stop.mockResolvedValue(
    scriptRun({
      status: "failed",
      end: {
        failure: "stopped",
        exitCode: null,
        signal: "SIGTERM",
        startedAt: runningSince,
        endedAt: new Date().toISOString(),
        pathSeen: null,
      },
    }),
  );

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText(
      "launch.sh is still running, after more than 10 minutes.",
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Stop it" }));
  await vi.waitFor(() => {
    expect(host.stop).toHaveBeenCalledWith({
      taskId: TASK_ID,
      script: "launch",
    });
  });
  expect(await screen.findByRole("alert")).toHaveTextContent("launch failed");
});

it("offers no stop before ten minutes", async () => {
  const runningSince = new Date(Date.now() - 9 * 60_000).toISOString();
  host.get.mockResolvedValue(scriptRun({ status: "running", runningSince }));

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText(
      "Running launch.sh. The agent starts when it passes.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Stop it" }),
  ).not.toBeInTheDocument();
});

it("shows a launch the host never ran on a ready worktree as failed, and runs it again", async () => {
  host.get.mockResolvedValue(scriptRun({ status: "idle" }));
  host.run.mockResolvedValue(scriptRun({ status: "running" }));

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "launch failed, so the agent has not started.",
  );
  expect(screen.getByRole("log")).toHaveTextContent(
    "launch.sh never ran: Verdikt quit before it could start",
  );
  fireEvent.click(screen.getByRole("button", { name: "Run again" }));
  await vi.waitFor(() => {
    expect(host.run).toHaveBeenCalledWith({
      taskId: TASK_ID,
      script: "launch",
    });
  });
});

it("shows the PATH launch.sh saw when a command was not found", async () => {
  host.get.mockResolvedValue(
    scriptRun({
      status: "failed",
      end: {
        failure: "exit",
        exitCode: 127,
        signal: null,
        startedAt: "2026-11-15T10:00:00.000Z",
        endedAt: "2026-11-15T10:00:00.200Z",
        pathSeen: "/usr/bin:/bin",
      },
    }),
  );

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const log = await screen.findByRole("log");
  expect(log).toHaveTextContent("launch.sh exited with code 127 after 0.2s");
  expect(screen.getByText("PATH seen by launch.sh:")).toHaveClass(
    "text-muted-foreground",
  );
  expect(screen.getByText("/usr/bin:/bin")).toBeInTheDocument();
});

it("follows what a running launch writes", async () => {
  host.get.mockResolvedValue(scriptRun({ status: "running" }));
  host.watchRun.mockResolvedValue(
    changes(
      {
        state: null,
        port: null,
        lines: [{ n: 0, stream: "out", text: "installing" }],
        dropped: 0,
        next: 1,
      },
      {
        state: {
          status: "running",
          question: null,
          runningSince: null,
          end: null,
        },
        port: 4310,
        lines: [{ n: 1, stream: "out", text: "linking" }],
        dropped: 0,
        next: 2,
      },
    ),
  );

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText("linking")).toBeInTheDocument();
  expect(screen.getByText("installing")).toBeInTheDocument();
});

it("tells why the host refused to run launch again", async () => {
  host.get.mockResolvedValue(scriptRun({ status: "declined" }));
  host.run.mockRejectedValue(new ORPCError("SCRIPT.WORKTREE_NOT_READY"));

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  fireEvent.click(
    await screen.findByRole("button", { name: "Review the script" }),
  );

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("SCRIPT.WORKTREE_NOT_READY");
  });
});

it("says when the scripts could not be read", async () => {
  host.get.mockRejectedValueOnce(new Error("refused"));

  await openWork({
    tasks: [task(READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("The scripts of this task could not be read."),
  ).toBeInTheDocument();
});

it("says why the worktree failed, and tries it again", async () => {
  await openWork({
    tasks: [
      task({
        kind: "worktree",
        status: "failed",
        path: null,
        failure: "base-missing",
      }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(screen.getByRole("alert")).toHaveTextContent(
    "The repository has no branch to start the worktree from.",
  );

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  expect(await screen.findByText("Creating the worktree…")).toBeInTheDocument();
});

it("offers no other try for a worktree that was never made", async () => {
  await openWork({
    tasks: [
      task({
        kind: "worktree",
        status: "failed",
        path: null,
        failure: "never-made",
      }),
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(screen.getByRole("alert")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Try again" }),
  ).not.toBeInTheDocument();
});

it("shows the page is not found for a task it does not know", async () => {
  await openWork({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText("Page not found")).toBeInTheDocument();
});

it("waits for the tasks, then says when they could not be loaded", async () => {
  host.list.mockRejectedValue(new Error("refused"));

  await openWork(null);

  expect(
    await screen.findByText("Tasks could not be loaded."),
  ).toBeInTheDocument();
});

const OFF_TASK: Task = { ...task(READY), state: "off" };

const OFF_BAR = "This task is off. Its worktree and branch are kept.";

function teardownRun(
  state: Partial<ScriptRun["state"]>,
  over: Partial<ScriptRun> = {},
): ScriptRun {
  return scriptRun(state, {
    script: "teardown",
    file: ".verdikt/teardown.sh",
    ...over,
  });
}

it("shows what teardown did on a task that is off, above the bar that says so, and no shell", async () => {
  host.get.mockResolvedValue(
    teardownRun(
      {
        status: "passed",
        end: {
          failure: null,
          exitCode: 0,
          signal: null,
          startedAt: "2026-11-15T10:00:00.000Z",
          endedAt: "2026-11-15T10:00:01.000Z",
          pathSeen: null,
        },
      },
      { lines: [{ n: 0, stream: "out", text: "stopped the server" }], next: 1 },
    ),
  );

  await openWork({
    tasks: [OFF_TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByRole("log", { name: "teardown log" }),
  ).toHaveTextContent("stopped the server");
  expect(screen.getByRole("status", { name: "" })).toHaveTextContent(OFF_BAR);
  expect(screen.queryByText("The task shell")).not.toBeInTheDocument();
  expect(host.get).toHaveBeenCalledWith({
    taskId: TASK_ID,
    script: "teardown",
  });
  expect(host.get).not.toHaveBeenCalledWith({
    taskId: TASK_ID,
    script: "launch",
  });
});

it.each([["absent" as const], ["idle" as const]])(
  "shows only the bar of a task that is off when teardown is %s",
  async (status) => {
    host.get.mockResolvedValue(teardownRun({ status }));

    await openWork({
      tasks: [OFF_TASK],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });

    expect(await screen.findByText(OFF_BAR)).toBeInTheDocument();
    expect(screen.queryByRole("log")).not.toBeInTheDocument();
    expect(screen.queryByText("The task shell")).not.toBeInTheDocument();
  },
);

it("waits while teardown is starting on a task that is off", async () => {
  host.get.mockResolvedValue(teardownRun({ status: "starting" }));
  host.watchRun.mockReturnValue(new Promise(() => undefined));

  await openWork({
    tasks: [OFF_TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  await vi.waitFor(() => {
    expect(host.watchRun).toHaveBeenCalledWith({
      taskId: TASK_ID,
      script: "teardown",
      after: 0,
    });
  });
  expect(
    await screen.findByRole("status", { name: "Loading" }),
  ).toBeInTheDocument();
  expect(screen.getByText(OFF_BAR)).toBeInTheDocument();
});

it("asks to trust teardown on a task that is off, and trusts it, or says it did not run", async () => {
  const question = {
    kind: "changed" as const,
    fingerprint: "def",
    lineCount: 1,
    content: "docker compose down\n",
    diff: null,
  };
  host.get.mockResolvedValue(teardownRun({ status: "waiting", question }));
  host.decline.mockResolvedValue(teardownRun({ status: "declined" }));
  host.run.mockResolvedValue(teardownRun({ status: "waiting", question }));
  host.trust.mockResolvedValue(teardownRun({ status: "running" }));

  await openWork({
    tasks: [OFF_TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  expect(
    await screen.findByText("Waiting for your decision on teardown.sh"),
  ).toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: "Don't run" }));

  expect(await screen.findByText("teardown did not run")).toBeInTheDocument();
  expect(screen.getByText(OFF_BAR)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Review the script" }));
  fireEvent.click(
    await screen.findByRole("button", { name: /Trust and run/u }),
  );
  await vi.waitFor(() => {
    expect(host.trust).toHaveBeenCalledWith({
      taskId: TASK_ID,
      script: "teardown",
      fingerprint: "def",
    });
  });
  expect(host.decline).toHaveBeenCalledWith({
    taskId: TASK_ID,
    script: "teardown",
  });
  expect(host.run).toHaveBeenCalledWith({
    taskId: TASK_ID,
    script: "teardown",
  });
});

it("reads teardown.sh again when its run waits on a question the host no longer has", async () => {
  host.get.mockResolvedValue(
    teardownRun({ status: "waiting", question: null }),
  );
  host.run.mockResolvedValue(teardownRun({ status: "absent" }));

  await openWork({
    tasks: [OFF_TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  await vi.waitFor(() => {
    expect(host.run).toHaveBeenCalledWith({
      taskId: TASK_ID,
      script: "teardown",
    });
  });
});

it("says teardown failed above the bar that still says the task is off, and runs it again", async () => {
  host.get.mockResolvedValue(
    teardownRun({
      status: "failed",
      end: {
        failure: "exit",
        exitCode: 1,
        signal: null,
        startedAt: "2026-11-15T10:00:00.000Z",
        endedAt: "2026-11-15T10:00:01.000Z",
        pathSeen: null,
      },
    }),
  );
  host.run.mockRejectedValue(new ORPCError("SCRIPT.WORKTREE_NOT_READY"));

  await openWork({
    tasks: [OFF_TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const failed = await screen.findByRole("alert");
  expect(failed).toHaveTextContent("teardown failed.");
  const off = screen.getByText(OFF_BAR);
  expect(
    failed.compareDocumentPosition(off) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Run again" }));
  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("SCRIPT.WORKTREE_NOT_READY");
  });
  expect(host.run).toHaveBeenCalledWith({
    taskId: TASK_ID,
    script: "teardown",
  });
});
