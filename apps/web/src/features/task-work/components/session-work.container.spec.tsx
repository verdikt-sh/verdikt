import { ORPCError } from "@orpc/client";
import type {
  FlowRun,
  ScriptRun,
  Session,
  Task,
  TaskList,
  WorktreePresence,
} from "@repo/sdk";
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  CONNECTED_TO_NORTHWIND,
  NORTHWIND_ID,
  serverWith,
} from "~/__tests__/server-state";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { SessionWorkContainer } from "~/features/task-work/session-work.container";
import { useCommandQuestionActions } from "~/hooks/use-command-questions";
import { endWaking } from "~/hooks/use-session-waking";
import {
  invalidatePresence,
  scriptRunQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { askWake, takeWake } from "~/lib/session-wake";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  get: vi.fn<(input: unknown) => Promise<unknown>>(),
  watchRun: vi.fn<(input: unknown) => Promise<AsyncIterable<unknown>>>(),
  turnSession: vi.fn<(input: unknown) => Promise<unknown>>(),
  find: vi.fn<() => Promise<unknown>>(),
  models: vi.fn<() => Promise<unknown>>(),
  notify: vi.fn<(code: string) => void>(),
  run: vi.fn<(input: unknown) => Promise<unknown>>(),
  openTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  worktreePresence: vi.fn<(input: unknown) => Promise<unknown>>(),
  flowRun: vi.fn<(input: unknown) => Promise<unknown>>(),
  workflowPhases: vi.fn<(input: unknown) => Promise<unknown>>(),
  moves: vi.fn<() => Promise<unknown>>(),
  server: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const client = {
    task: {
      list: () => host.list(),
      create: () => host.list(),
      restoreRun: () => Promise.resolve({ run: null, next: 0 }),
      restore: () => new Promise(() => undefined),
      restoreSettled: () => new Promise(() => undefined),
      restoreWorktree: () => new Promise(() => undefined),
      worktreePresence: (input: unknown) => host.worktreePresence(input),
    },
    flow: {
      run: (input: unknown) => host.flowRun(input),
      workflowPhases: (input: unknown) => host.workflowPhases(input),
    },
    session: {
      turn: (input: unknown) => host.turnSession(input),
      restore: () => new Promise(() => undefined),
    },
    agentProvider: { find: () => host.find(), models: () => host.models() },
    openIn: {
      list: () =>
        Promise.resolve({
          items: [{ id: "zed", kind: "editor", name: "Zed", hidden: false }],
          detected: true,
        }),
      openTask: (input: unknown) => host.openTask(input),
    },
    deviceStorage: { onlyOnServer: () => host.moves() },
    server: { get: () => host.server() },
    script: {
      get: (input: unknown) => host.get(input),
      watchRun: (input: unknown) => host.watchRun(input),
      run: (input: unknown) => host.run(input),
      trust: () => host.get({}),
      decline: () => host.get({}),
      stop: () => Promise.resolve(null),
    },
  };
  return fakeHost(client as never);
});

const NO_STATUS =
  "No status: hooks are off in Claude Code. Remove disableAllHooks from its settings, then resume the session.";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";

const A_FEW_SECONDS_MS = 5000;

const TURN_ON = { sessionId: SESSION_ID, state: "on" };

const READY = {
  kind: "worktree" as const,
  status: "ready" as const,
  path: "/Users/me/Verdikt/worktrees/platform/fix-the-login",
  failure: null,
};

const SHIP_AT_FIRST_STEP = {
  runId: "run-1",
  status: "running",
  flowName: "ship",
  steps: [
    {
      kind: "skill",
      id: "research",
      skill: "research",
      version: null,
      args: null,
      prompt: "/research",
      transition: "waits",
      status: null,
      round: 0,
    },
    {
      kind: "skill",
      id: "implement",
      skill: "implement",
      version: null,
      args: null,
      prompt: "/implement",
      transition: "waits",
      status: null,
      round: 0,
    },
  ],
  seq: 0,
  stepIndex: 0,
  round: 0,
  missing: [],
  stop: null,
  conflict: null,
  suspension: null,
  answer: null,
  paused: false,
  done: false,
  upcoming: 1,
  next: null,
  parent: null,
  source: null,
  continues: false,
  skipTo: [],
  reruns: [],
} satisfies FlowRun;

const PRESENT = {
  kind: "present",
  shown: null,
  branch: null,
} satisfies WorktreePresence;

const MISSING = {
  kind: "missing",
  shown: "~/Verdikt/worktrees/platform/fix-the-login",
  branch: { name: "ada/fix-the-login", state: "kept", base: "main" },
} satisfies WorktreePresence;

function session(state: Session["state"] = "on"): Session {
  return {
    id: SESSION_ID,
    title: "Write the tests",
    status: "idle",
    markedUnread: false,
    state,
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  };
}

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: TASK_ID,
    title: "Fix the login",
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [session()],
    repoName: "platform",
    branch: "ada/fix-the-login",
    worktree: READY,
    state: "on",
    ...overrides,
  };
}

function scriptRun(status: ScriptRun["state"]["status"]): ScriptRun {
  return {
    taskId: TASK_ID,
    script: "launch",
    repoName: "platform",
    worktree: "~/Verdikt/worktrees/platform/fix-the-login",
    file: ".verdikt/launch.sh",
    port: 4310,
    state: { status, question: null, runningSince: null, end: null },
    lines: [],
    dropped: 0,
    next: 0,
  };
}

async function* noChange() {
  yield* await Promise.resolve([]);
}

beforeEach(() => {
  mounts.count = 0;
  for (const call of Object.values(host)) call.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  host.get.mockResolvedValue(scriptRun("passed"));
  host.watchRun.mockResolvedValue(noChange());
  host.turnSession.mockResolvedValue(null);
  host.run.mockResolvedValue(scriptRun("running"));
  host.worktreePresence.mockReturnValue(new Promise(() => undefined));
  host.flowRun.mockResolvedValue(null);
  host.moves.mockResolvedValue({ moves: [] });
  host.server.mockResolvedValue(serverWith(null));
  takeWake(SESSION_ID);
  endWaking(SESSION_ID);
  host.find.mockResolvedValue({
    installation: {
      agent: "Claude",
      path: "/usr/local/bin/claude",
      version: "2.4.1",
    },
  });
  host.models.mockResolvedValue({
    models: [],
    complete: true,
    hooksOff: false,
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
});

afterEach(() => {
  vi.useRealTimers();
  focusManager.setFocused(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const mounts = { count: 0 };

function CountedTerminal() {
  useEffect(() => {
    mounts.count += 1;
  }, []);
  return <p>The session terminal</p>;
}

function openSession(list: TaskList | null, sessionId = SESSION_ID) {
  return openSessionRoute(list, sessionId).queryClient;
}

function openSessionRoute(list: TaskList | null, sessionId = SESSION_ID) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (list !== null) {
    queryClient.setQueryData(taskListQuery().queryKey, list);
  }
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <header>
            <HeaderSlot name="title" />
          </header>
          <HeaderSlot name="actions" />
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
          path: "/tasks/$taskId/sessions/$sessionId",
          component: () => (
            <SessionWorkContainer
              terminal={<CountedTerminal />}
              kept={<p>The last screen</p>}
            />
          ),
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId",
          component: () => <p>The task view</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/new-session",
          component: () => <p>New session</p>,
        }),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK_ID}/sessions/${sessionId}`],
    }),
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { queryClient, router, view };
}

it("marks in the header a session whose Claude Code has its hooks off, and says in full on focus why it has no status and what brings it back", async () => {
  host.models.mockResolvedValue({
    models: [],
    complete: true,
    hooksOff: true,
  });
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  const banner = await screen.findByRole("banner");
  await within(banner).findByText("No status");
  expect(within(banner).queryByText(NO_STATUS)).not.toBeInTheDocument();
  act(() => {
    within(banner).getByRole("link", { name: "Fix the login" }).focus();
  });
  await userEvent.tab();

  expect(await screen.findByRole("tooltip")).toHaveTextContent(NO_STATUS);
});

it("says nothing about the status while the hooks are on", async () => {
  openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });
  await screen.findByRole("heading", { level: 1, name: "Write the tests" });
  await act(() => Promise.resolve());

  expect(screen.queryByText("No status")).not.toBeInTheDocument();
});

it("keeps quiet about hooks for a session that is off", async () => {
  host.models.mockResolvedValue({
    models: [],
    complete: true,
    hooksOff: true,
  });
  openSession({
    tasks: [task({ sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });
  await screen.findByRole("heading", { level: 1, name: "Write the tests" });
  await act(() => Promise.resolve());

  expect(screen.queryByText("No status")).not.toBeInTheDocument();
});

function resumeButton(): Promise<HTMLElement> {
  return screen.findByRole("button", { name: "Resume" });
}

it("heads the route with the task, which opens the task view, then the session and its glyph", async () => {
  openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  const banner = await screen.findByRole("banner");
  expect(
    await within(banner).findByRole("heading", {
      level: 1,
      name: "Write the tests",
    }),
  ).toBeInTheDocument();
  const link = within(banner).getByRole("link", { name: "Fix the login" });
  fireEvent.click(link);
  expect(await screen.findByText("The task view")).toBeInTheDocument();
});

it("heads the session with no On or Off of its task and no branch, unlike the task view", async () => {
  openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  const banner = await screen.findByRole("banner");
  await within(banner).findByRole("heading", { name: "Write the tests" });
  expect(banner).toHaveTextContent(/^Fix the login\/Write the testsClaude$/u);
  expect(within(banner).queryByText(/^(?:On|Off)$/u)).not.toBeInTheDocument();
  expect(banner).not.toHaveTextContent("ada/fix-the-login");
});

it("puts Open in among the header's actions, and opens the session's task in the chosen item", async () => {
  host.openTask.mockResolvedValue({ shown: "~/Verdikt/fix-the-login" });
  openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  const button = await screen.findByRole("button", { name: /Open in/u });
  fireEvent.pointerDown(button, { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole("menuitem", { name: /Zed/u }));

  await vi.waitFor(() => {
    expect(host.openTask).toHaveBeenCalledWith({
      taskId: TASK_ID,
      itemId: "zed",
    });
  });
});

it("shows the session's terminal once launch passed", async () => {
  openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  expect(await screen.findByText("The session terminal")).toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("says the worktree is being created, and shows no terminal", async () => {
  openSession({
    tasks: [
      task({
        worktree: {
          kind: "worktree",
          status: "creating",
          path: null,
          failure: null,
        },
      }),
    ],
    flowConversations: [],
    toolConversations: [],
  });

  expect(await screen.findByText("Creating the worktree…")).toBeInTheDocument();
  expect(screen.queryByText("The session terminal")).not.toBeInTheDocument();
});

it("offers the flow's Next step while the task's worktree is there", async () => {
  host.flowRun.mockResolvedValue(SHIP_AT_FIRST_STEP);
  host.worktreePresence.mockResolvedValue(PRESENT);
  openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  expect(
    await screen.findByRole("button", { name: "Next step: /implement" }),
  ).toBeInTheDocument();
});

const DEEP_AT_ITS_WORKFLOW = {
  ...SHIP_AT_FIRST_STEP,
  flowName: "ship-compare",
  steps: [
    {
      kind: "workflow",
      workflow: "ship-deep",
      args: null,
      prompt: "Run the ship-deep workflow",
      transition: "goes-on",
      status: "running",
      round: 0,
    },
  ],
  upcoming: null,
} satisfies FlowRun;

const PHASES = {
  phases: [
    { index: 0, title: "Explore", status: "done", agents: [] },
    {
      index: 1,
      title: "Verify",
      status: "running",
      agents: [{ label: "check the tests", status: "running" }],
    },
  ],
};

it("heads the open phase of a workflow step with its place, and lists its agents above the terminal", async () => {
  host.flowRun.mockResolvedValue(DEEP_AT_ITS_WORKFLOW);
  host.workflowPhases.mockResolvedValue(PHASES);
  const { router } = openSessionRoute({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  act(() => {
    router.history.push(`/tasks/${TASK_ID}/sessions/${SESSION_ID}?phase=1`);
  });

  expect(await screen.findByText("phase 2 of 2")).toBeInTheDocument();
  expect(
    within(screen.getByRole("region", { name: "Flow" })).getByText(
      /^\/ship-compare/,
    ),
  ).toHaveTextContent("/ship-compare › workflow ship-deep › Verify");
  expect(
    within(screen.getByRole("region", { name: "Phase agents" })).getByText(
      "check the tests",
    ),
  ).toBeInTheDocument();
  expect(host.workflowPhases).toHaveBeenCalledWith({ runId: "run-1", seq: 0 });
});

it("shows no phase and asks for none when no phase is open", async () => {
  host.flowRun.mockResolvedValue(DEEP_AT_ITS_WORKFLOW);
  host.workflowPhases.mockResolvedValue(PHASES);
  openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  expect(
    await screen.findByRole("region", { name: "Flow" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("region", { name: "Phase agents" }),
  ).not.toBeInTheDocument();
  expect(host.workflowPhases).not.toHaveBeenCalled();
});

it("offers no Next step while the task's worktree is missing, and offers it again once it is back and the window comes to the front", async () => {
  host.flowRun.mockResolvedValue(SHIP_AT_FIRST_STEP);
  host.worktreePresence.mockResolvedValue(MISSING);
  const queryClient = openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  expect(
    await screen.findByRole("alert", { name: "Missing worktree" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Flow" })).toHaveTextContent(
    "Step 1 of 2",
  );
  expect(
    screen.queryByRole("button", { name: /Next step/u }),
  ).not.toBeInTheDocument();

  host.worktreePresence.mockResolvedValue(PRESENT);
  await act(() => invalidatePresence(queryClient, TASK_ID));

  expect(
    await screen.findByRole("button", { name: "Next step: /implement" }),
  ).toBeInTheDocument();
});

it("hides the flow's Next step once the worktree leaves the disk while the session stays open, and offers it again once the folder is back", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  host.flowRun.mockResolvedValue(SHIP_AT_FIRST_STEP);
  host.worktreePresence.mockResolvedValue(PRESENT);
  openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  expect(
    await screen.findByRole("button", { name: "Next step: /implement" }),
  ).toBeInTheDocument();

  host.worktreePresence.mockResolvedValue(MISSING);
  await act(() => vi.advanceTimersByTimeAsync(A_FEW_SECONDS_MS));

  expect(
    screen.queryByRole("button", { name: /Next step/u }),
  ).not.toBeInTheDocument();

  host.worktreePresence.mockResolvedValue(PRESENT);
  await act(() => vi.advanceTimersByTimeAsync(A_FEW_SECONDS_MS));

  expect(
    screen.getByRole("button", { name: "Next step: /implement" }),
  ).toBeInTheDocument();
});

it("says a session it does not know is not found", async () => {
  openSession(
    { tasks: [task()], flowConversations: [], toolConversations: [] },
    "0190a4c0-0000-7000-9000-0000000000ff",
  );

  expect(await screen.findByText(/not found/iu)).toBeInTheDocument();
});

it("says the tasks could not be loaded", async () => {
  host.list.mockRejectedValue(new Error("lost"));
  openSession(null);

  expect(
    await screen.findByText("Tasks could not be loaded."),
  ).toBeInTheDocument();
});

it("bars a session that is off, says its conversation is kept, and resumes it", async () => {
  const answer = Promise.withResolvers<null>();
  host.turnSession.mockReturnValue(answer.promise);
  const queryClient = openSession({
    tasks: [task({ sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });

  expect(
    await screen.findByText("This session is off. Its conversation is kept."),
  ).toBeInTheDocument();
  expect(screen.getByText("The session terminal")).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(host.get).toHaveBeenCalledOnce();
  });
  fireEvent.click(await resumeButton());

  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      state: "on",
    });
  });
  await vi.waitFor(() => {
    expect(
      screen.queryByText("This session is off. Its conversation is kept."),
    ).not.toBeInTheDocument();
  });
  answer.resolve(null);
  await vi.waitFor(() => {
    expect(queryClient.isMutating()).toBe(0);
  });
  expect(host.get).toHaveBeenCalledOnce();
});

it("bars a task that is off, turns it on and resumes its session, then reads its scripts again", async () => {
  const queryClient = openSession({
    tasks: [task({ state: "off", sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });
  queryClient.setQueryData(
    scriptRunQuery(TASK_ID, "launch").queryKey,
    scriptRun("passed"),
  );

  expect(
    await screen.findByText(
      "This task is off. Its worktree and branch are kept.",
    ),
  ).toBeInTheDocument();
  host.list.mockResolvedValue({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });
  fireEvent.click(await resumeButton());

  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      state: "on",
    });
  });
  await vi.waitFor(() => {
    expect(host.get).toHaveBeenCalledWith({
      taskId: TASK_ID,
      script: "launch",
    });
  });
  expect(await screen.findByText("The session terminal")).toBeInTheDocument();
});

it("keeps the same terminal mounted while its session turns off and on again", async () => {
  const queryClient = openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });
  await screen.findByText("The session terminal");

  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks: [task({ sessions: [session("off")] })],
      flowConversations: [],
      toolConversations: [],
    });
  });
  expect(
    await screen.findByText("This session is off. Its conversation is kept."),
  ).toBeInTheDocument();
  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks: [task()],
      flowConversations: [],
      toolConversations: [],
    });
  });
  await vi.waitFor(() => {
    expect(
      screen.queryByText("This session is off. Its conversation is kept."),
    ).not.toBeInTheDocument();
  });

  expect(mounts.count).toBe(1);
});

it("bars a session the host refused to resume with the cause, Retry and Start new conversation, and no notice", async () => {
  host.turnSession.mockRejectedValueOnce(
    new ORPCError("SESSION.ALREADY_RUNNING", {
      message: "SESSION.ALREADY_RUNNING",
    }),
  );
  openSession({
    tasks: [task({ sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });

  fireEvent.click(await resumeButton());

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This session's agent is still running.",
  );
  expect(screen.getByText("The session terminal")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Resume" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Start new conversation" }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/new-session`);
  expect(host.notify).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));

  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledTimes(2);
  });
  await vi.waitFor(() => {
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

it("bars a task that is off with the cause when the host refused to turn it on and resume its session", async () => {
  host.turnSession.mockRejectedValue(new Error("lost"));
  openSession({
    tasks: [task({ state: "off", sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });

  fireEvent.click(await resumeButton());

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The session could not be resumed.",
  );
  expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
});

it("says a session whose conversation is only on the server gets it back while it resumes", async () => {
  host.server.mockResolvedValue(CONNECTED_TO_NORTHWIND);
  host.turnSession.mockReturnValue(new Promise(() => undefined));
  host.moves.mockResolvedValue({
    moves: [
      {
        kind: "conversations",
        id: SESSION_ID,
        name: "Fix the login",
        bytes: 2048,
        taskId: TASK_ID,
        taskTitle: "Fix the login",
        organisationId: NORTHWIND_ID,
        state: "moved",
        reason: null,
        leavesAt: null,
      },
    ],
  });
  openSession({
    tasks: [task({ orgId: NORTHWIND_ID, sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });
  const button = await resumeButton();
  await vi.waitFor(() => {
    expect(host.moves).toHaveBeenCalledWith();
  });
  expect(
    screen.getByText("This session is off. Its conversation is kept."),
  ).toBeInTheDocument();

  fireEvent.click(button);

  expect(
    await screen.findByText("Bringing its conversation back from Northwind"),
  ).toBeInTheDocument();
});

it("greys Resume out when Claude Code is missing, and resumes nothing", async () => {
  host.find.mockResolvedValue({ installation: null });
  openSession({
    tasks: [task({ sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });

  const button = await resumeButton();
  await vi.waitFor(() => {
    expect(button).toHaveAttribute("aria-disabled", "true");
  });
  fireEvent.click(button);

  expect(host.turnSession).not.toHaveBeenCalled();
});

it("keeps the last screen of a session whose agent this version does not have, says so, and offers a new one", async () => {
  openSession({
    tasks: [task({ sessions: [{ ...session("off"), agent: "gone" }] })],
    flowConversations: [],
    toolConversations: [],
  });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This version of Verdikt does not have the agent of this session.",
  );
  expect(screen.getByRole("region", { name: "Session" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Retry" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  expect(
    screen.getByRole("link", { name: "Start new conversation" }),
  ).toBeInTheDocument();
  expect(host.turnSession).not.toHaveBeenCalled();
});

it("puts Conversation not found in place of the terminal and its bar when the host has no conversation left to resume", async () => {
  openSession({
    tasks: [
      task({ sessions: [{ ...session("off"), conversationMissing: true }] }),
    ],
    flowConversations: [],
    toolConversations: [],
  });

  const notice = await screen.findByRole("alert", {
    name: "Conversation not found",
  });
  expect(notice).toHaveTextContent(
    "“Write the tests” cannot resume: Claude Code no longer has this conversation",
  );
  expect(screen.queryByText("The session terminal")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Resume" }),
  ).not.toBeInTheDocument();
});

it("puts Conversation not found in place of the task's off bar too when the task is off", async () => {
  openSession({
    tasks: [
      task({
        state: "off",
        sessions: [{ ...session("off"), conversationMissing: true }],
      }),
    ],
    flowConversations: [],
    toolConversations: [],
  });

  expect(
    await screen.findByRole("alert", { name: "Conversation not found" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("The session terminal")).not.toBeInTheDocument();
  expect(
    screen.queryByText("This task is off. Its worktree and branch are kept."),
  ).not.toBeInTheDocument();
});

it("asks to resume from Retry on Conversation not found, and keeps the notice when the conversation is still gone", async () => {
  host.turnSession.mockRejectedValue(
    new ORPCError("SESSION.CONVERSATION_NOT_FOUND", {
      message: "SESSION.CONVERSATION_NOT_FOUND",
    }),
  );
  openSession({
    tasks: [
      task({
        state: "off",
        sessions: [{ ...session("off"), conversationMissing: true }],
      }),
    ],
    flowConversations: [],
    toolConversations: [],
  });
  const notice = await screen.findByRole("alert", {
    name: "Conversation not found",
  });

  fireEvent.click(within(notice).getByRole("button", { name: "Retry" }));

  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledWith(TURN_ON);
  });
  await vi.waitFor(() => {
    expect(
      within(notice).getByRole("button", { name: "Retry" }),
    ).not.toHaveAttribute("aria-disabled");
  });
  expect(notice).toBeInTheDocument();
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(screen.queryByText("The session terminal")).not.toBeInTheDocument();
});

it("says to connect when only the organisation's server has the conversation, and tries again from Retry", async () => {
  host.turnSession.mockRejectedValueOnce(
    new ORPCError("SESSION.CONVERSATION_UNREACHABLE", {
      message: "SESSION.CONVERSATION_UNREACHABLE",
    }),
  );
  openSession({
    tasks: [task({ sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });
  fireEvent.click(await screen.findByRole("button", { name: "Resume" }));
  const notice = await screen.findByRole("alert");
  expect(notice).toHaveTextContent(
    "Connect to your organisation to continue this conversation: only its server has it.",
  );

  fireEvent.click(within(notice).getByRole("button", { name: "Retry" }));

  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledTimes(2);
  });
});

it("keeps the terminal of a session whose conversation went missing once it is on again", async () => {
  openSession({
    tasks: [
      task({ sessions: [{ ...session("on"), conversationMissing: true }] }),
    ],
    flowConversations: [],
    toolConversations: [],
  });

  expect(await screen.findByText("The session terminal")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("wakes the session that is off when its wake was asked before its screen opened", async () => {
  askWake(SESSION_ID);
  openSession({
    tasks: [task({ state: "off", sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });

  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledExactlyOnceWith(TURN_ON);
  });
});

it("wakes the session that is off when its wake is asked on its screen, and only once while it wakes", async () => {
  host.turnSession.mockReturnValue(new Promise(() => undefined));
  openSession({
    tasks: [task({ sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });
  await resumeButton();
  expect(host.turnSession).not.toHaveBeenCalled();

  act(() => {
    askWake(SESSION_ID);
  });
  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledExactlyOnceWith(TURN_ON);
  });
  act(() => {
    askWake(SESSION_ID);
  });
  await act(() => Promise.resolve());

  expect(host.turnSession).toHaveBeenCalledOnce();
});

it("wakes no session whose screen is only looked at", async () => {
  openSession({
    tasks: [task({ state: "off", sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });

  await resumeButton();
  await act(() => Promise.resolve());

  expect(host.turnSession).not.toHaveBeenCalled();
});

function endedTask(memberTaskState: "archived" | "gone"): Task {
  return task({
    state: "off",
    sessions: [session("off")],
    pickedUp: { memberName: "Léa Moreau", memberTaskState },
  });
}

it("says who archived a picked-up task under its old session, offers no Resume and no new conversation, and wakes nothing", async () => {
  askWake(SESSION_ID);
  openSession({
    tasks: [endedTask("archived")],
    flowConversations: [],
    toolConversations: [],
  });

  expect(
    await screen.findByText(
      "Léa Moreau archived this task. Its sessions stay readable, but no new one can start.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("The session terminal")).toBeInTheDocument();
  expect(
    screen.queryByText("This task is off. Its worktree and branch are kept."),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Resume" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Start new conversation" }),
  ).not.toBeInTheDocument();
  await act(() => Promise.resolve());
  expect(host.turnSession).not.toHaveBeenCalled();
});

it("says who removed a picked-up task under its old session, even when its conversation is gone", async () => {
  openSession({
    tasks: [
      {
        ...endedTask("gone"),
        sessions: [{ ...session("off"), conversationMissing: true }],
      },
    ],
    flowConversations: [],
    toolConversations: [],
  });

  expect(
    await screen.findByText(
      "Léa Moreau removed this task. Its sessions stay readable, but no new one can start.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Retry|Resume/u }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Start new conversation" }),
  ).not.toBeInTheDocument();
});

const OTHER_ID = "0190a4c0-0000-7000-9000-000000000002";

async function resumeThenShowOther(sent: Promise<unknown>) {
  host.turnSession.mockReturnValueOnce(sent);
  const sessions = [session("off"), { ...session("off"), id: OTHER_ID }];
  const { router } = openSessionRoute({
    tasks: [task({ sessions })],
    flowConversations: [],
    toolConversations: [],
  });
  fireEvent.click(await resumeButton());
  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledExactlyOnceWith(TURN_ON);
  });
  const show = (sessionId: string) =>
    act(() =>
      router.navigate({
        to: "/tasks/$taskId/sessions/$sessionId",
        params: { taskId: TASK_ID, sessionId },
      }),
    );
  await show(OTHER_ID);
  return { show };
}

it("wakes a session at once when its wake is asked while another session is still being turned on", async () => {
  await resumeThenShowOther(new Promise(() => undefined));
  await resumeButton();

  act(() => {
    askWake(OTHER_ID);
  });

  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenLastCalledWith({
      sessionId: OTHER_ID,
      state: "on",
    });
  });
});

it("resumes a session from its bar while another session is still being turned on", async () => {
  await resumeThenShowOther(new Promise(() => undefined));

  const button = await resumeButton();
  expect(button).toBeEnabled();
  expect(button).not.toHaveAttribute("aria-disabled", "true");
  fireEvent.click(button);

  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenLastCalledWith({
      sessionId: OTHER_ID,
      state: "on",
    });
  });
});

it("still says why a session was not resumed when another was resumed before the refusal came", async () => {
  const refused = Promise.withResolvers<null>();
  const { show } = await resumeThenShowOther(refused.promise);
  fireEvent.click(await resumeButton());
  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledTimes(2);
  });

  await act(async () => {
    refused.reject(new Error("lost"));
    await refused.promise.catch(() => null);
  });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await show(SESSION_ID);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The session could not be resumed.",
  );
});

it("forgets a wake asked for a session that is on, so it stays off when it goes off a moment later", async () => {
  const queryClient = openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });
  await screen.findByText("The session terminal");

  act(() => {
    askWake(SESSION_ID);
  });
  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks: [task({ sessions: [session("off")] })],
      flowConversations: [],
      toolConversations: [],
    });
  });
  await resumeButton();
  await act(() => Promise.resolve());

  expect(host.turnSession).not.toHaveBeenCalled();
});

const INSTALLED = {
  agent: "Claude",
  path: "/usr/local/bin/claude",
  version: "2.4.1",
};

it.each([
  { title: "is on", asked: session("on"), installation: INSTALLED },
  {
    title: "has no conversation left to resume",
    asked: { ...session("off"), conversationMissing: true },
    installation: INSTALLED,
  },
  {
    title: "cannot start for want of Claude Code",
    asked: session("off"),
    installation: null,
  },
])("wakes no session that $title", async ({ asked, installation }) => {
  host.find.mockResolvedValue({ installation });
  openSession({
    tasks: [task({ sessions: [asked] })],
    flowConversations: [],
    toolConversations: [],
  });
  await screen.findByRole("heading", { level: 1, name: "Write the tests" });
  await vi.waitFor(() => {
    expect(host.find).toHaveBeenCalled();
  });
  await act(() => Promise.resolve());

  act(() => {
    askWake(SESSION_ID);
  });
  await act(() => Promise.resolve());

  expect(host.turnSession).not.toHaveBeenCalled();
});

it("keeps the last screen and says Waking, with no button, while launch runs for the session it wakes", async () => {
  host.get.mockResolvedValue(scriptRun("running"));
  openSession({
    tasks: [task({ state: "off", sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });
  host.list.mockResolvedValue({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  fireEvent.click(await resumeButton());

  expect(await screen.findByText("Waking…")).toBeInTheDocument();
  expect(screen.getByText("The last screen")).toBeInTheDocument();
  expect(screen.queryByText("The session terminal")).not.toBeInTheDocument();
  expect(
    within(screen.getByRole("region", { name: "Session" })).queryByRole(
      "button",
    ),
  ).not.toBeInTheDocument();
  expect(host.turnSession).toHaveBeenCalledOnce();
});

it("shows a launch that takes more than ten minutes, with its stop, even for a session it wakes", async () => {
  const run = scriptRun("running");
  const runningSince = new Date(Date.now() - 11 * 60_000).toISOString();
  host.get.mockResolvedValue({
    ...run,
    state: { ...run.state, runningSince },
  });
  openSession({
    tasks: [task({ state: "off", sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  });
  host.list.mockResolvedValue({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  fireEvent.click(await resumeButton());

  expect(
    await screen.findByRole("button", { name: "Stop it" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("Waking…")).not.toBeInTheDocument();
});

it("shows launch running, not Waking, for a session nobody woke", async () => {
  host.get.mockResolvedValue(scriptRun("running"));
  openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  expect(
    await screen.findByText(
      /^Running .+\. The agent starts when it passes\.$/u,
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText("Waking…")).not.toBeInTheDocument();
  expect(screen.queryByText("The last screen")).not.toBeInTheDocument();
});

it("says launch failed in place of the session, runs it again on Retry and offers a new conversation", async () => {
  host.get.mockResolvedValue(scriptRun("failed"));
  openSession({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
  });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "launch failed, so the agent has not started.",
  );
  expect(screen.queryByText("The session terminal")).not.toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Start new conversation" }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/new-session`);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));

  await vi.waitFor(() => {
    expect(host.run).toHaveBeenCalledExactlyOnceWith({
      taskId: TASK_ID,
      script: "launch",
    });
  });
});

it("says the claude of a session that is off failed, resumes it on Retry and offers a new conversation", async () => {
  openSession({
    tasks: [task({ sessions: [{ ...session("off"), status: "failed" }] })],
    flowConversations: [],
    toolConversations: [],
  });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Claude Code stopped with an error, so this session is off. Its conversation is kept.",
  );
  expect(screen.getByText("The session terminal")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Resume" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Start new conversation" }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/new-session`);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));

  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledExactlyOnceWith(TURN_ON);
  });
});

it("lets the sentence of the off bar and of the failed bar take a second line when the width is short", async () => {
  const { unmount } = openSessionRoute({
    tasks: [task({ sessions: [session("off")] })],
    flowConversations: [],
    toolConversations: [],
  }).view;

  await screen.findByText("This session is off. Its conversation is kept.");
  expect(
    screen
      .getAllByRole("status")
      .filter(
        (bar) =>
          within(bar).queryByText(
            "This session is off. Its conversation is kept.",
          ) !== null,
      )
      .map((bar) => bar.dataset.fit),
  ).toEqual(["wrap"]);
  unmount();
  openSession({
    tasks: [task({ sessions: [{ ...session("off"), status: "failed" }] })],
    flowConversations: [],
    toolConversations: [],
  });

  expect(await screen.findByRole("alert")).toHaveAttribute("data-fit", "wrap");
});

it("greys Retry and Start new conversation out when Claude Code is missing", async () => {
  host.find.mockResolvedValue({ installation: null });
  openSession({
    tasks: [task({ sessions: [{ ...session("off"), status: "failed" }] })],
    flowConversations: [],
    toolConversations: [],
  });

  const retry = await screen.findByRole("button", { name: "Retry" });
  await vi.waitFor(() => {
    expect(retry).toHaveAttribute("aria-disabled", "true");
  });
  expect(
    screen.getByRole("button", { name: "Start new conversation" }),
  ).toHaveAttribute("aria-disabled", "true");
  expect(
    screen.queryByRole("link", { name: "Start new conversation" }),
  ).not.toBeInTheDocument();
});

it("keeps the bar of a task that is off for its session that failed", async () => {
  openSession({
    tasks: [
      task({
        state: "off",
        sessions: [{ ...session("off"), status: "failed" }],
      }),
    ],
    flowConversations: [],
    toolConversations: [],
  });

  expect(
    await screen.findByText(
      "This task is off. Its worktree and branch are kept.",
    ),
  ).toBeInTheDocument();
  expect(await resumeButton()).toBeInTheDocument();
});

it.each(["waiting", "declined", "running", "failed", "passed"] as const)(
  "shows the question of its agent while launch is %s",
  async (status) => {
    host.get.mockResolvedValue(scriptRun(status));
    let store: ReturnType<typeof useCommandQuestionActions> | null = null;
    function Asker() {
      store = useCommandQuestionActions();
      return null;
    }
    render(<Asker />);
    openSession({
      tasks: [task()],
      flowConversations: [],
      toolConversations: [],
    });
    act(() => {
      store?.replace([
        {
          id: SESSION_ID,
          owner: { kind: "session", taskId: TASK_ID, sessionId: SESSION_ID },
          asker: "Claude",
          action: "run on this device the script",
          subjects: ['"launch"'],
          details: [],
          cannotUndo: false,
          lasting: null,
          shown: null,
          hidden: null,
          askedAt: "2026-11-16T10:00:00.000Z",
        },
      ]);
    });

    expect(
      await screen.findByText(/Claude wants to run on this device/u),
    ).toBeInTheDocument();
    act(() => {
      store?.replace([]);
    });
  },
);
