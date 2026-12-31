import type {
  FlowRun,
  RestoreRun,
  ScriptRun,
  StepScriptRun,
  StepsOfRun,
  Task,
  TaskList,
  TaskRun,
  ToolCallDetail,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useParams,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { toolCall } from "~/__tests__/tools";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { StepWorkContainer } from "~/features/task-work/step-work.container";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  runStep: vi.fn<(input: unknown) => Promise<unknown>>(),
  taskRuns: vi.fn<(input: unknown) => Promise<unknown>>(),
  step: vi.fn<(input: unknown) => Promise<unknown>>(),
  stepsOfRun: vi.fn<(input: unknown) => Promise<unknown>>(),
  watchStep: vi.fn<(input: unknown) => Promise<AsyncIterable<unknown>>>(),
  documents: vi.fn<(input: unknown) => Promise<unknown>>(),
  restoreRun: vi.fn<(input: unknown) => Promise<unknown>>(),
  taskCalls: vi.fn<(input: unknown) => Promise<unknown>>(),
  watchCall: vi.fn<(input: unknown) => Promise<AsyncIterable<unknown>>>(),
  launch: vi.fn<(input: unknown) => Promise<unknown>>(),
  stopLaunch: vi.fn<(input: unknown) => Promise<unknown>>(),
  runLaunch: vi.fn<(input: unknown) => Promise<unknown>>(),
  trustLaunch: vi.fn<(input: unknown) => Promise<unknown>>(),
  declineLaunch: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const client = {
    task: { restoreRun: (input: unknown) => host.restoreRun(input) },
    flow: {
      runStep: (input: unknown) => host.runStep(input),
      taskRuns: (input: unknown) => host.taskRuns(input),
      stepsOfRun: (input: unknown) => host.stepsOfRun(input),
    },
    tool: {
      taskCalls: (input: unknown) => host.taskCalls(input),
      watchTaskCalls: () => new Promise(() => undefined),
      watchCall: (input: unknown) => host.watchCall(input),
    },
    document: { list: (input: unknown) => host.documents(input) },
    script: {
      step: (input: unknown) => host.step(input),
      watchStep: (input: unknown) => host.watchStep(input),
      get: (input: unknown) => host.launch(input),
      stop: (input: unknown) => host.stopLaunch(input),
      run: (input: unknown) => host.runLaunch(input),
      trust: (input: unknown) => host.trustLaunch(input),
      decline: (input: unknown) => host.declineLaunch(input),
      watchRun: () => Promise.resolve(noChange()),
    },
    openIn: {
      list: () => Promise.resolve({ items: [], detected: true }),
    },
  };
  return fakeHost(client as never);
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const RUN_ID = "0190a4c0-0000-7000-8000-00000000f10e";

const SESSION_ID = "0190a4c0-0000-7000-9000-000000000002";

const RUN = {
  runId: RUN_ID,
  status: "failed",
  flowName: "ship",
  steps: [
    {
      kind: "skill",
      id: "implement",
      skill: "implement",
      version: null,
      args: null,
      prompt: "/implement",
      transition: "goes-on",
      status: null,
      round: 0,
    },
    {
      kind: "script",
      id: "tests",
      path: "scripts/check.sh",
      transition: "goes-on",
      outputs: {},
      status: null,
      round: 0,
    },
    {
      kind: "skill",
      id: "fix",
      skill: "fix",
      version: null,
      args: null,
      prompt: "/fix",
      transition: "waits",
      status: null,
      round: 0,
    },
  ],
  seq: 1,
  stepIndex: 1,
  round: 0,
  missing: [],
  stop: null,
  conflict: null,
  suspension: null,
  answer: null,
  paused: false,
  done: false,
  upcoming: 2,
  next: null,
  parent: null,
  source: null,
  continues: false,
  skipTo: [],
  reruns: [],
} satisfies FlowRun;

const ATTEMPT = {
  sessionId: null,
  failure: null,
  signal: null,
  startedAt: "2026-12-18T10:00:00.000Z",
  endedAt: "2026-12-18T10:00:48.000Z",
};

const CHECKED_TWICE = {
  inputs: [],
  startedAt: "2026-12-18T10:00:00.000Z",
  source: null,
  steps: [
    {
      id: "tests",
      kind: "script",
      does: "scripts/check.sh",
      next: [],
      status: "failed",
      session: null,
      max: null,
      agent: null,
      stepRuns: [
        {
          seq: 1,
          stepId: "tests",
          round: 0,
          looped: false,
          earlierSessionIds: [],
          status: "failed",
          target: { kind: "step", runId: RUN_ID, seq: 1 },
          item: null,
          kept: false,
          variants: null,
          keepFailure: null,
          lane: null,
          workspace: "shared",
          merge: null,
          join: null,
          resolving: null,
          agent: null,
          workflow: null,
          outputs: [],
          answer: null,
          startedAt: ATTEMPT.startedAt,
          endedAt: ATTEMPT.endedAt,
          attempts: [
            { ...ATTEMPT, attempt: 0, status: "failed", exitCode: 1 },
            { ...ATTEMPT, attempt: 1, status: "failed", exitCode: 1 },
          ],
        },
      ],
    },
  ],
} satisfies StepsOfRun;

function task(): Task {
  return {
    id: TASK_ID,
    title: "Add rate limiting to the public API",
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "platform",
    branch: "ada/rate-limiting",
    worktree: {
      kind: "worktree",
      status: "ready",
      path: "/Users/me/Verdikt/worktrees/platform/rate-limiting",
      failure: null,
    },
    state: "on",
  };
}

function withSession(): Task {
  return {
    ...task(),
    sessions: [
      {
        id: SESSION_ID,
        title: "implement · terse",
        status: "idle",
        markedUnread: false,
        state: "off",
        lastActiveAt: "2026-12-18T10:53:00.000Z",
        conversationMissing: false,
        agent: "claude",
      },
    ],
  };
}

function stepRun(over: Partial<StepScriptRun>): StepScriptRun {
  return {
    id: `${RUN_ID}/1/1`,
    runId: RUN_ID,
    seq: 1,
    attempt: 0,
    script: "scripts/check.sh",
    status: "failed",
    starting: false,
    ending: "code",
    exitCode: 1,
    signal: null,
    pathSeen: null,
    missingCommand: null,
    log: {
      lines: [{ n: 0, stream: "err", text: "Tests  1 failed | 211 passed" }],
      dropped: 0,
      next: 1,
    },
    diff: null,
    startedAt: "2026-12-18T10:00:00.000Z",
    endedAt: "2026-12-18T10:00:48.000Z",
    worktree: "~/Verdikt/worktrees/platform/rate-limiting",
    port: 4312,
    ...over,
  };
}

async function* noChange() {
  yield* await Promise.resolve([]);
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  for (const call of Object.values(host)) call.mockReset();
  host.runStep.mockResolvedValue({ run: RUN, seq: 1, taskId: TASK_ID });
  host.watchStep.mockResolvedValue(noChange());
  host.taskRuns.mockResolvedValue({ runs: [] });
  host.stepsOfRun.mockResolvedValue(CHECKED_TWICE);
  host.documents.mockResolvedValue({ documents: [] });
  host.restoreRun.mockResolvedValue({ run: null, next: 0 });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function SessionShown() {
  const { sessionId } = useParams({ strict: false });
  return <p>Session {sessionId}</p>;
}

function openStep(list: TaskList, at: number | string = 1) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, list);
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <header>
            <HeaderSlot name="title" />
          </header>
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
          path: "/tasks/$taskId/runs/$runId/steps/$seq",
          component: StepWorkContainer,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/sessions/$sessionId",
          component: SessionShown,
        }),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK_ID}/runs/${RUN_ID}/steps/${String(at)}`],
    }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

it("reads a script step that failed: its title and round, its log with how it ended, and a bar with nothing to answer", async () => {
  host.runStep.mockResolvedValue({
    run: { ...RUN, round: 1 },
    seq: 1,
    taskId: TASK_ID,
  });
  host.step.mockResolvedValue(stepRun({}));
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  const log = await screen.findByRole("log", {
    name: "./scripts/check.sh log",
  });
  await vi.waitFor(() => {
    expect(screen.getByRole("banner")).toHaveTextContent("tests · round 2");
  });
  expect(screen.getByRole("img", { name: "Failed" })).toBeInTheDocument();
  expect(log).toHaveTextContent(
    "~/Verdikt/worktrees/platform/rate-limiting · VERDIKT_PORT=4312",
  );
  expect(screen.getByText("$ ./scripts/check.sh")).toBeInTheDocument();
  expect(screen.getByText("Exited with code 1")).toHaveClass(
    "text-destructive",
  );
  expect(
    screen.getByText(
      "Read-only log. This step runs a command; there is nothing to answer.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("exit 1 · 48s")).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Flow" })).toHaveTextContent(
    "Step 2 of 3",
  );
  expect(host.step).toHaveBeenCalledWith({
    runId: RUN_ID,
    seq: 1,
    attempt: null,
  });
});

it("heads a script step that failed at the limit of its loop as one that waits for the user", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...RUN,
      status: "waiting",
      stop: { kind: "limit", max: 1, target: "implement" },
    },
    seq: 1,
    taskId: TASK_ID,
  });
  host.step.mockResolvedValue(stepRun({}));
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByRole("button", { name: "One more round" }),
  ).toBeVisible();
  expect(
    await screen.findByRole("img", { name: "Needs input" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("img", { name: "Failed" })).not.toBeInTheDocument();
});

it("writes the port of a lane once, next to the name of its worktree", async () => {
  host.stepsOfRun.mockResolvedValue({
    ...CHECKED_TWICE,
    steps: CHECKED_TWICE.steps.map((step) => ({
      ...step,
      stepRuns: step.stepRuns.map((played) => ({
        ...played,
        lane: { worktree: "try-careful", port: 4312 },
      })),
    })),
  });
  host.runStep.mockResolvedValue({ run: RUN, seq: 1, taskId: TASK_ID });
  host.step.mockResolvedValue(stepRun({}));
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByRole("region", { name: "Lane worktree" }),
  ).toHaveTextContent("VERDIKT_PORT=4312");
  expect(
    await screen.findByRole("log", { name: "./scripts/check.sh log" }),
  ).not.toHaveTextContent("VERDIKT_PORT");
});

it("reads an earlier attempt of a script step on its own page, with nothing to act on", async () => {
  host.runStep.mockResolvedValue({
    run: { ...RUN, status: "waiting", stop: { kind: "failed" } },
    seq: 1,
    taskId: TASK_ID,
  });
  host.step.mockResolvedValue(stepRun({}));
  openStep(
    {
      tasks: [task()],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    "1?attempt=0",
  );

  await screen.findByRole("log", { name: "./scripts/check.sh log" });
  await vi.waitFor(() => {
    expect(screen.getByRole("banner")).toHaveTextContent(/tests$/u);
  });
  expect(host.step).toHaveBeenCalledWith({
    runId: RUN_ID,
    seq: 1,
    attempt: 0,
  });
  expect(
    screen.queryByRole("button", { name: "Retry" }),
  ).not.toBeInTheDocument();
});

it("reads a script step played again in a later round, whose place in the run is past the steps of its flow", async () => {
  host.runStep.mockResolvedValue({
    run: { ...RUN, seq: 4, round: 1 },
    seq: 4,
    taskId: TASK_ID,
  });
  host.step.mockResolvedValue(stepRun({ seq: 4 }));
  openStep(
    {
      tasks: [task()],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    4,
  );

  expect(
    await screen.findByRole("log", { name: "./scripts/check.sh log" }),
  ).toBeInTheDocument();
  const flow = screen.getByRole("region", { name: "Flow" });
  expect(flow).toHaveTextContent("Step 2 of 3");
  expect(flow).not.toHaveTextContent(/, round/u);
  expect(host.step).toHaveBeenCalledWith({
    runId: RUN_ID,
    seq: 4,
    attempt: null,
  });
});

it("shows what changed in a script that changed after the run started, and says it did not run", async () => {
  host.step.mockResolvedValue(
    stepRun({
      ending: "changed",
      exitCode: null,
      log: { lines: [], dropped: 0, next: 0 },
      diff: {
        added: 1,
        removed: 1,
        lines: [
          { change: "removed", before: 3, after: null, text: "pnpm test" },
          { change: "added", before: null, after: 3, text: "true" },
        ],
      },
    }),
  );
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText(
      "./scripts/check.sh changed after the run started; it did not run.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("pnpm test")).toBeInTheDocument();
  expect(screen.queryByRole("log")).not.toBeInTheDocument();
  expect(screen.getByText("changed · 48s")).toBeInTheDocument();
});

it("says a step that is still running is running, and follows its log", async () => {
  host.step.mockResolvedValue(
    stepRun({
      status: "running",
      ending: null,
      exitCode: null,
      endedAt: null,
      startedAt: new Date().toISOString(),
    }),
  );
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText(/^running · \d+s$/u)).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "Working" })).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(host.watchStep).toHaveBeenCalledWith(
      expect.objectContaining({ runId: RUN_ID, seq: 1, after: 1 }),
    );
  });
});

function runningStep(): FlowRun {
  return {
    ...RUN,
    status: "running",
    steps: RUN.steps.map((step, index) =>
      index === 1 ? { ...step, status: "running" } : step,
    ),
  };
}

it.each([
  ["no script yet", null],
  ["the end of the attempt before", stepRun({ attempt: 0 })],
])(
  "follows the log of a running step opened before its script starts, on %s",
  async (_name, read) => {
    host.runStep.mockResolvedValue({
      run: runningStep(),
      seq: 1,
      taskId: TASK_ID,
    });
    host.step.mockResolvedValue(read);
    const begun = Promise.withResolvers<StepScriptRun>();
    host.watchStep.mockResolvedValue(
      (async function* started() {
        yield await begun.promise;
      })(),
    );
    openStep({
      tasks: [task()],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
    await vi.waitFor(() => {
      expect(host.watchStep).toHaveBeenCalledWith({
        runId: RUN_ID,
        seq: 1,
        attempt: null,
        after: 0,
      });
    });

    begun.resolve(
      stepRun({
        id: `${RUN_ID}/1/2`,
        attempt: 1,
        status: "running",
        ending: null,
        exitCode: null,
        endedAt: null,
        log: {
          lines: [{ n: 0, stream: "out", text: "Second 1 of 30" }],
          dropped: 0,
          next: 1,
        },
      }),
    );

    expect(await screen.findByText("Second 1 of 30")).toBeInTheDocument();
    expect(screen.queryByText(/failed \| 211/u)).not.toBeInTheDocument();
  },
);

it("waits for no script on the page of an earlier attempt", async () => {
  host.runStep.mockResolvedValue({
    run: runningStep(),
    seq: 1,
    taskId: TASK_ID,
  });
  host.step.mockResolvedValue(stepRun({}));
  openStep(
    {
      tasks: [task()],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    "1?attempt=0",
  );

  await screen.findByRole("log");

  expect(host.watchStep).not.toHaveBeenCalled();
});

const WAITING_LAUNCH = {
  status: "waiting",
  question: {
    kind: "first",
    fingerprint: "abc",
    content: "#!/bin/sh\npnpm install\n",
    lineCount: 2,
    diff: null,
  },
  end: null,
  runningSince: null,
} satisfies ScriptRun["state"];

function openWaitingStep(
  state: ScriptRun["state"],
  { starting }: { starting: boolean } = { starting: true },
): ScriptRun {
  const launch = {
    taskId: TASK_ID,
    script: "launch",
    repoName: "platform",
    worktree: "~/Verdikt/worktrees/platform/rate-limiting",
    file: ".verdikt/launch.sh",
    port: 4312,
    state,
    lines: [],
    dropped: 0,
    next: 0,
  } satisfies ScriptRun;
  const [first, , last] = RUN.steps;
  host.runStep.mockResolvedValue({
    run: {
      ...RUN,
      status: "running",
      steps: [first, { ...RUN.steps[1], status: "running" }, last],
    },
    seq: 1,
    taskId: TASK_ID,
  });
  host.step.mockResolvedValue(
    stepRun({
      status: "running",
      starting,
      ending: null,
      exitCode: null,
      endedAt: null,
    }),
  );
  host.launch.mockResolvedValue(launch);
  host.stopLaunch.mockResolvedValue(launch);
  host.runLaunch.mockResolvedValue(launch);
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  return launch;
}

it("asks for launch.sh on a step that waits for it, with one question and no log, then shows the log once it is trusted", async () => {
  const launch = openWaitingStep(WAITING_LAUNCH);

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Run launch.sh from platform?");
  expect(dialog).toHaveTextContent("pnpm install");
  expect(screen.queryByText(/^running ·/u)).not.toBeInTheDocument();
  host.trustLaunch.mockResolvedValue({
    ...launch,
    state: { status: "passed", question: null, end: null, runningSince: null },
  });
  fireEvent.click(screen.getByRole("button", { name: /Trust and run/u }));

  expect(await screen.findByText(/^running ·/u)).toBeInTheDocument();
  expect(host.trustLaunch).toHaveBeenCalledWith({
    taskId: TASK_ID,
    script: "launch",
    fingerprint: "abc",
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("says nothing ran once launch.sh is refused on a step, and offers to review it", async () => {
  const launch = openWaitingStep(WAITING_LAUNCH);
  const declined = {
    ...launch,
    state: {
      status: "declined",
      question: null,
      end: null,
      runningSince: null,
    },
  } satisfies ScriptRun;
  host.declineLaunch.mockResolvedValue(declined);
  host.runLaunch.mockResolvedValue({ ...launch, state: WAITING_LAUNCH });
  fireEvent.click(await screen.findByRole("button", { name: /Don't run/u }));

  expect(
    await screen.findByText("launch did not run, so the step has not started"),
  ).toBeInTheDocument();
  expect(screen.queryByText(/^running ·/u)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Review the script" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "Run launch.sh from platform?",
  );
});

it("says on a step that waits for a launch.sh of more than ten minutes that it is still running, and stops it", async () => {
  openWaitingStep({
    status: "running",
    question: null,
    end: null,
    runningSince: new Date(Date.now() - 11 * 60_000).toISOString(),
  });

  expect(
    await screen.findByText(
      "launch.sh is still running, after more than 10 minutes.",
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Stop it" }));
  await vi.waitFor(() => {
    expect(host.stopLaunch).toHaveBeenCalledWith({
      taskId: TASK_ID,
      script: "launch",
    });
  });
});

it("says on a step that waits for a launch.sh that failed or was stopped why it has not started, and runs it again", async () => {
  openWaitingStep({
    status: "failed",
    question: null,
    end: {
      failure: "stopped",
      exitCode: null,
      signal: "SIGTERM",
      startedAt: "2026-09-10T10:00:00.000Z",
      endedAt: "2026-09-10T10:11:00.000Z",
      pathSeen: null,
    },
    runningSince: null,
  });

  expect(
    await screen.findByText("launch failed, so this step has not started."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Run again" }));
  await vi.waitFor(() => {
    expect(host.runLaunch).toHaveBeenCalledWith(
      expect.objectContaining({ taskId: TASK_ID, script: "launch" }),
    );
  });
});

it("says nothing of a launch.sh that failed on a step whose script already runs", async () => {
  openWaitingStep(
    {
      status: "failed",
      question: null,
      end: {
        failure: "exit",
        exitCode: 1,
        signal: null,
        startedAt: "2026-09-10T10:00:00.000Z",
        endedAt: "2026-09-10T10:11:00.000Z",
        pathSeen: null,
      },
      runningSince: null,
    },
    { starting: false },
  );

  await vi.waitFor(() => {
    expect(host.launch).toHaveBeenCalled();
  });
  expect(await screen.findByLabelText("Step")).toBeInTheDocument();
  expect(
    screen.queryByText("launch failed, so this step has not started."),
  ).not.toBeInTheDocument();
});

it("says the step could not be loaded when the host fails to read it, rather than that nothing is there", async () => {
  host.runStep.mockRejectedValue(new Error("the host is gone"));
  host.step.mockResolvedValue(stepRun({}));
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("This step could not be loaded."),
  ).toBeInTheDocument();
  expect(
    screen.queryByText("There is nothing at this address."),
  ).not.toBeInTheDocument();
});

it("says the script of the step could not be loaded when the host fails to read it", async () => {
  host.step.mockRejectedValue(new Error("the host is gone"));
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("This step could not be loaded."),
  ).toBeInTheDocument();
});

const ASKING = {
  ...RUN,
  status: "suspended",
  steps: RUN.steps.map((step, index) =>
    index === 1
      ? {
          kind: "ask",
          id: "scope",
          question: "Which scope?",
          transition: "goes-on",
          status: "suspended",
          round: 0,
        }
      : step,
  ),
  suspension: {
    kind: "ask",
    question: "Which scope?",
    fields: [],
    buttons: ["ok"],
    continues: true,
    notify: null,
  },
};

it("shows a suspended ask step with its question", async () => {
  host.runStep.mockResolvedValue({ run: ASKING, seq: 1, taskId: TASK_ID });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByRole("form", { name: "Answer the step" }),
  ).toHaveTextContent("Which scope?");
  expect(screen.getByRole("banner")).toHaveTextContent("scope");
  expect(host.step).not.toHaveBeenCalled();
});

const RESTORING = {
  kind: "task",
  step: "worktree",
  failure: null,
  sessionId: null,
  worktree: {
    path: "/repos/platform/fix-the-login",
    shown: "/repos/platform/fix-the-login",
    branch: "fix",
    base: null,
  },
  documents: { count: null, folder: "docs" },
  port: 4310,
} satisfies RestoreRun;

it.each([
  { ...RESTORING, step: "worktree" },
  { ...RESTORING, step: "documents" },
  {
    ...RESTORING,
    step: "documents",
    failure: { cause: "unknown", reason: "" },
  },
])(
  "shows the restore of the task, not a question nobody can answer yet: %j",
  async (run) => {
    host.runStep.mockResolvedValue({ run: ASKING, seq: 1, taskId: TASK_ID });
    host.restoreRun.mockResolvedValue({ run, next: 1 });
    openStep({
      tasks: [task()],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });

    expect(
      await screen.findByText(/^Recreating the worktree|^Worktree recreated/u),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("form", { name: "Answer the step" }),
    ).not.toBeInTheDocument();
  },
);

it("asks the question again as soon as the worktree of the restored task is back", async () => {
  host.runStep.mockResolvedValue({ run: ASKING, seq: 1, taskId: TASK_ID });
  host.restoreRun.mockResolvedValue({
    run: { ...RESTORING, step: "launch" },
    next: 1,
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByRole("form", { name: "Answer the step" }),
  ).toBeInTheDocument();
});

it("shows the choice card of a suspended choose step, and nothing of an approval", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...RUN,
      status: "suspended",
      steps: RUN.steps.map((step, index) =>
        index === 1
          ? {
              kind: "choose",
              id: "pick",
              question: "Which build goes on?",
              variants: "build",
              transition: "goes-on",
              status: "suspended",
              round: 0,
            }
          : step,
      ),
      suspension: {
        kind: "choice",
        question: "Which build goes on?",
        variants: [],
        suggested: null,
        reasons: [],
        variantStep: true,
        notify: null,
      },
    },
    seq: 1,
    taskId: TASK_ID,
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByRole("group", { name: "Choose a variant" }),
  ).toBeInTheDocument();
  expect(screen.queryByText(/approve/u)).not.toBeInTheDocument();
});

it("shows a choose step already answered with who kept which variant, rather than a page that is not found", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...RUN,
      status: "running",
      steps: RUN.steps.map((step, index) =>
        index === 1
          ? {
              kind: "choose",
              id: "pick",
              question: "Which build goes on?",
              variants: "build",
              transition: "goes-on",
              status: "success",
              round: 0,
            }
          : step,
      ),
      answer: {
        kind: "person",
        by: null,
        via: null,
        note: null,
        script: null,
        choice: "fancy",
        at: "2026-12-19T10:00:00.000Z",
      },
    },
    seq: 1,
    taskId: TASK_ID,
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByRole("heading", { name: "Kept fancy" }),
  ).toBeVisible();
  expect(screen.getByRole("region", { name: "Step" })).toHaveTextContent(
    /by you, in the app · 19 Dec/u,
  );
  expect(screen.queryByLabelText("Answered")).not.toBeInTheDocument();
  expect(screen.queryByText(/it is over/u)).not.toBeInTheDocument();
  expect(screen.getByRole("banner")).toHaveTextContent("pick");
  expect(host.step).not.toHaveBeenCalled();
});

it("shows a script step waiting for approval without reading a script run it has not started", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...RUN,
      status: "suspended",
      suspension: {
        kind: "approval",
        payload: "./scripts/check.sh",
        notify: null,
      },
    },
    seq: 1,
    taskId: TASK_ID,
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByRole("group", { name: "Approve the step" }),
  ).toHaveTextContent("./scripts/check.sh");
  expect(
    screen.getByText(
      "This step runs once you approve it; rejecting it ends the run.",
    ),
  ).toBeInTheDocument();
  expect(host.step).not.toHaveBeenCalled();
});

it("offers to create the worktree again on a script step whose task never got one", async () => {
  host.runStep.mockResolvedValue({ run: RUN, seq: 1, taskId: TASK_ID });
  host.step.mockResolvedValue(null);
  const failed = task();
  openStep({
    tasks: [
      {
        ...failed,
        worktree: { ...failed.worktree, status: "failed", path: null },
      },
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByRole("button", { name: "Try again" }),
  ).toBeInTheDocument();
});

it("says the log of an earlier run was not kept when there is none", async () => {
  host.runStep.mockResolvedValue({ run: RUN, seq: 1, taskId: TASK_ID });
  host.step.mockResolvedValue(null);
  openStep(
    {
      tasks: [task()],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    "1?attempt=0",
  );

  expect(
    await screen.findByText("The log of this run was not kept."),
  ).toBeInTheDocument();
});

it.each([
  ["a script waiting for approval", null],
  [
    "a question",
    {
      kind: "ask" as const,
      id: "ask",
      question: "Ship it?",
      transition: "goes-on" as const,
      status: "canceled" as const,
      round: 0,
    },
  ],
])(
  "says %s stopped before it ended when its flow is stopped by hand",
  async (_name, asked) => {
    host.runStep.mockResolvedValue({
      run: {
        ...RUN,
        status: "canceled",
        done: true,
        steps: RUN.steps.map((step, index) =>
          index === 1 ? (asked ?? { ...step, status: "canceled" }) : step,
        ),
      },
      seq: 1,
      taskId: TASK_ID,
    });
    host.step.mockResolvedValue(null);
    openStep({
      tasks: [task()],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });

    expect(
      await screen.findByText("Stopped before it ended."),
    ).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Flow" })).toHaveTextContent(
      "Canceled",
    );
  },
);

it("says an interrupted script step whose script never ran was stopped before it ran", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...RUN,
      status: "interrupted",
      steps: RUN.steps.map((step, index) =>
        index === 1 ? { ...step, status: "interrupted" } : step,
      ),
    },
    seq: 1,
    taskId: TASK_ID,
  });
  host.step.mockResolvedValue(null);
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("This step was stopped before it ran."),
  ).toBeInTheDocument();
  expect(screen.queryByText(/may already have acted/u)).not.toBeInTheDocument();
});

it("says a skill step waiting for approval stopped before it ended when its flow is stopped by hand", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...RUN,
      status: "canceled",
      stepIndex: 0,
      stop: null,
      steps: RUN.steps.map((step, index) =>
        index === 0 ? { ...step, status: "canceled" } : step,
      ),
    },
    seq: 0,
    taskId: TASK_ID,
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("Stopped before it ended."),
  ).toBeInTheDocument();
});

it("does not say a step asked when it waits for outputs it never got", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...RUN,
      status: "waiting",
      stop: { kind: "needs", steps: ["implement"] },
      steps: RUN.steps.map((step, index) =>
        index === 1
          ? {
              kind: "ask",
              id: "ask",
              question: "Ship it?",
              transition: "goes-on",
              status: "waiting",
              round: 0,
            }
          : step,
      ),
    },
    seq: 1,
    taskId: TASK_ID,
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("This step has not asked its question yet."),
  ).toBeInTheDocument();
});

it("says a script step rejected before it ran ended its run, rather than loading a script run that never comes", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...RUN,
      status: "canceled",
      steps: RUN.steps.map((step, index) =>
        index === 1 ? { ...step, status: "canceled" } : step,
      ),
      answer: {
        kind: "person",
        by: null,
        via: null,
        note: null,
        script: null,
        choice: "rejected",
        at: "2026-12-19T10:00:00.000Z",
      },
    },
    seq: 1,
    taskId: TASK_ID,
  });
  host.step.mockResolvedValue(null);
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("This step ended its run before it ran."),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("status", { name: "Loading" }),
  ).not.toBeInTheDocument();
});

function listsAVariantLeft(target: (label: string) => string): void {
  const variants = [
    { label: "careful", rank: 1, kept: "kept" as const, seq: 0 },
    { label: "terse", rank: 2, kept: "not-kept" as const, seq: 1 },
  ].map((variant) => ({
    status: "success" as const,
    skill: "implement",
    model: null,
    dir: null,
    documents: `variants/${variant.label}`,
    ...variant,
  }));
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        taskId: TASK_ID,
        runId: RUN_ID,
        flowName: "ship",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "success",
        stop: null,
        paused: false,
        stepIndex: 1,
        stepCount: 2,
        outputs: [],
        steps: variants.map(({ seq, label }) => ({
          seq,
          stepId: "try",
          round: 0,
          looped: false,
          earlierSessionIds: [],
          kept: false,
          variants,
          status: "success",
          target: { kind: "session", sessionId: target(label) },
          item: { index: seq, count: 2, label },
          sub: null,
        })),
      },
    ],
  });
}

it("lists the variants of an answered choice, and a click opens the conversation of one", async () => {
  listsAVariantLeft((label) => (label === "terse" ? SESSION_ID : "gone"));
  host.runStep.mockResolvedValue({
    run: {
      ...RUN,
      status: "failed",
      seq: 2,
      stepIndex: 1,
      steps: RUN.steps.map((step, index) =>
        index === 1
          ? {
              kind: "choose",
              id: "pick",
              question: null,
              variants: "try",
              transition: "goes-on",
              status: "success",
              round: 0,
            }
          : step,
      ),
      answer: {
        kind: "script",
        by: "@ana",
        via: "Slack #ship",
        note: "Shorter is better",
        script: "scripts/notify.sh",
        choice: "careful",
        at: "2026-12-19T10:00:00.000Z",
      },
    },
    seq: 2,
    taskId: TASK_ID,
  });
  openStep(
    {
      tasks: [withSession()],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    "2",
  );

  const list = await screen.findByRole("list", { name: "Variants" });
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["carefulkept", "tersenot kept"]);
  expect(within(list).getByRole("link", { name: /terse/u })).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/sessions/${SESSION_ID}`,
  );
  const page = screen.getByRole("region", { name: "Step" });
  expect(page).toHaveTextContent("by @ana through Slack #ship");
  expect(page).toHaveTextContent("“Shorter is better”");
});

it("does not say a variant is kept while it could not be applied", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...RUN,
      steps: RUN.steps.map((step, index) =>
        index === 1
          ? {
              kind: "choose",
              id: "pick",
              question: null,
              variants: "try",
              transition: "goes-on",
              status: "failed",
              round: 0,
            }
          : step,
      ),
      answer: {
        kind: "person",
        by: null,
        via: null,
        note: null,
        script: null,
        choice: "careful",
        at: "2026-12-19T10:00:00.000Z",
      },
    },
    seq: 1,
    taskId: TASK_ID,
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByRole("heading", { name: "Picked careful" }),
  ).toBeVisible();
});

it("goes from the step of a variant that was not kept to its conversation", async () => {
  listsAVariantLeft(() => SESSION_ID);
  host.runStep.mockResolvedValue({ run: RUN, seq: 1, taskId: TASK_ID });
  const router = openStep({
    tasks: [withSession()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${SESSION_ID}`,
    );
  });
});

it("shows what is left of a variant that was not kept and has no conversation, rather than its step", async () => {
  listsAVariantLeft((label) => `gone-${label}`);
  host.runStep.mockResolvedValue({ run: RUN, seq: 1, taskId: TASK_ID });
  host.documents.mockResolvedValue({
    documents: ["variants/terse/plan.md", "variants/careful/plan.md"].map(
      (name) => ({
        name,
        path: `/tasks/${name}`,
        kind: "markdown",
        title: name,
        excerpt: "",
        modifiedAt: "2026-12-18T10:00:00.000Z",
        initialPrompt: false,
      }),
    ),
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByRole("heading", { name: "terse · not kept" }),
  ).toBeVisible();
  expect(
    await screen.findByRole("list", { name: "Artifacts · 1" }),
  ).toHaveTextContent("variants/terse/plan.md");
});

it("shows the join block of a merge step that joins every part, from the merge its run reports", async () => {
  const mergeStep = {
    kind: "merge" as const,
    id: "merge",
    transition: "goes-on" as const,
    status: "success" as const,
    round: 0,
  };
  host.runStep.mockResolvedValue({
    run: { ...RUN, steps: [RUN.steps[0], mergeStep, RUN.steps[1]] },
    seq: 1,
    taskId: TASK_ID,
  });
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        taskId: TASK_ID,
        runId: RUN_ID,
        flowName: "ship",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "running",
        stop: null,
        paused: false,
        stepIndex: 2,
        stepCount: 3,
        outputs: [],
        steps: [
          {
            seq: 1,
            stepId: "merge",
            round: 0,
            looped: false,
            earlierSessionIds: [],
            kept: false,
            variants: null,
            status: "success",
            target: { kind: "step", runId: RUN_ID, seq: 1 },
            item: null,
            sub: null,
            merge: {
              phase: "done",
              lanes: [
                {
                  lane: "api",
                  outcome: "merged",
                  paths: [],
                  hunks: 0,
                  unmarked: [],
                },
              ],
              next: { id: "tests", does: "scripts/check.sh" },
              failure: null,
              resolve: {
                agent: null,
                model: "sonnet",
                effort: "medium",
                always: false,
              },
              agent: null,
            },
          },
        ],
      },
    ],
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText("api merged into the task")).toBeVisible();
  expect(screen.getByText("Then tests runs")).toBeVisible();
  expect(host.step).not.toHaveBeenCalled();
});

const CHILD_RUN_ID = "0190a4c0-0000-7000-8000-00000000c41d";

function flowStepRun(
  status: "running" | "success" | null,
  foreach = false,
): FlowRun {
  return {
    ...RUN,
    status: "running",
    steps: RUN.steps.map((step, index) =>
      index === 1
        ? {
            kind: "flow",
            id: "final",
            flow: "final",
            foreach,
            transition: "goes-on",
            outputs: {},
            status,
            round: 0,
          }
        : step,
    ),
  };
}

function taskRunWithChild(sub: TaskRun["steps"][number]["sub"]): TaskRun {
  return {
    taskId: TASK_ID,
    runId: RUN_ID,
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 1,
    stepCount: 3,
    steps: [
      {
        seq: 1,
        stepId: "final",
        round: 0,
        looped: false,
        earlierSessionIds: [],
        status: "running",
        target: { kind: "step", runId: RUN_ID, seq: 1 },
        item: null,
        lane: null,
        workspace: "shared" as const,
        merge: null,
        join: null,
        resolving: null,
        variants: null,
        keepFailure: null,
        kept: false,
        agent: null,
        workflow: null,
        sub,
      },
    ],
    outputs: [],
    agent: "claude",
  };
}

it("takes a flow step to the sub-step its sub-flow is on, rather than a page that is not found", async () => {
  host.runStep.mockResolvedValue({
    run: flowStepRun("running"),
    seq: 1,
    taskId: TASK_ID,
  });
  host.taskRuns.mockResolvedValue({
    runs: [
      taskRunWithChild({
        runId: CHILD_RUN_ID,
        flowName: "final",
        status: "running",
        stop: null,
        paused: false,
        stepIndex: 1,
        stepCount: 2,
        steps: [
          {
            seq: 0,
            stepId: "test",
            round: 0,
            looped: false,
            earlierSessionIds: [],
            status: "success",
            target: { kind: "step", runId: CHILD_RUN_ID, seq: 0 },
            item: null,
            lane: null,
            workspace: "shared" as const,
            merge: null,
            join: null,
            resolving: null,
            variants: null,
            keepFailure: null,
            kept: false,
            agent: null,
            workflow: null,
          },
          {
            seq: 1,
            stepId: "review",
            round: 0,
            looped: false,
            earlierSessionIds: [],
            status: "running",
            target: { kind: "session", sessionId: "review-session" },
            item: null,
            lane: null,
            workspace: "shared" as const,
            merge: null,
            join: null,
            resolving: null,
            variants: null,
            keepFailure: null,
            kept: false,
            agent: null,
            workflow: null,
          },
        ],
      }),
    ],
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText("Session review-session")).toBeInTheDocument();
  expect(screen.queryByText(/not found/iu)).not.toBeInTheDocument();
  expect(host.step).not.toHaveBeenCalled();
});

it("shows a flow step whose sub-flow has not started with its name and says it has not started", async () => {
  host.runStep.mockResolvedValue({
    run: flowStepRun(null),
    seq: 1,
    taskId: TASK_ID,
  });
  host.taskRuns.mockResolvedValue({ runs: [taskRunWithChild(null)] });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("The sub-flow has not started yet."),
  ).toBeInTheDocument();
  expect(screen.getByRole("banner")).toHaveTextContent("final · /final");
  expect(screen.getByRole("region", { name: "Flow" })).toHaveTextContent(
    "Step 2 of 3",
  );
  expect(host.step).not.toHaveBeenCalled();
});

it("says a flow step with foreach: runs its sub-flow once per item, rather than that it did not run it, before any item started", async () => {
  host.runStep.mockResolvedValue({
    run: flowStepRun("success", true),
    seq: 1,
    taskId: TASK_ID,
  });
  host.taskRuns.mockResolvedValue({
    runs: [{ ...taskRunWithChild(null), steps: [] }],
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText(
      "Each item of this step runs the sub-flow in a child run of its own.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByText("This step did not run its sub-flow in this run."),
  ).not.toBeInTheDocument();
});

function itemRun(
  index: number,
  over: Pick<TaskRun["steps"][number], "status" | "target">,
): TaskRun["steps"][number] {
  return {
    seq: index + 2,
    stepId: "test",
    round: 0,
    looped: false,
    earlierSessionIds: [],
    item: { index, count: 3, label: `item ${String(index)}` },
    lane: null,
    workspace: "shared",
    merge: null,
    join: null,
    resolving: null,
    variants: null,
    keepFailure: null,
    kept: false,
    agent: null,
    workflow: null,
    sub: null,
    ...over,
  };
}

it("takes a foreach step to the item that failed, rather than saying the step did not run", async () => {
  host.runStep.mockResolvedValue({
    run: { ...RUN, status: "waiting" },
    seq: 1,
    taskId: TASK_ID,
  });
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        ...taskRunWithChild(null),
        status: "waiting",
        steps: [
          itemRun(0, {
            status: "failed",
            target: { kind: "session", sessionId: "failed-item" },
          }),
          itemRun(1, {
            status: "success",
            target: { kind: "session", sessionId: "last-item" },
          }),
        ],
      },
    ],
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText("Session failed-item")).toBeInTheDocument();
});

it("takes a foreach step whose items went well to the last one played", async () => {
  host.runStep.mockResolvedValue({ run: RUN, seq: 1, taskId: TASK_ID });
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        ...taskRunWithChild(null),
        steps: [0, 1].map((index) =>
          itemRun(index, {
            status: "success",
            target: { kind: "session", sessionId: `item-${String(index)}` },
          }),
        ),
      },
    ],
  });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(await screen.findByText("Session item-1")).toBeInTheDocument();
});

it("says an item refused before its session has none to open, with Retry above, rather than a page that is not found", async () => {
  host.runStep.mockResolvedValue({
    run: {
      ...RUN,
      status: "waiting",
      stop: { kind: "failed" },
      steps: RUN.steps.map((step, index) =>
        index === 1
          ? {
              kind: "skill",
              id: "upgrade",
              skill: "upgrade",
              version: null,
              args: null,
              prompt: "/upgrade",
              transition: "goes-on",
              status: "failed",
              round: 0,
            }
          : step,
      ),
    },
    seq: 1,
    taskId: TASK_ID,
  });
  host.taskRuns.mockResolvedValue({ runs: [] });
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  expect(
    await screen.findByText("This step has no session to open."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
});

const TOOL_STEP = {
  kind: "tool",
  id: "publish",
  tool: "reports/publish",
  with: { client: "nova", report: "report.md" },
  arguments: null,
  confirm: true,
  transition: "goes-on",
  outputs: {},
  status: "running",
  round: 0,
} as const;

const COMMAND =
  "$ verdikt tool run reports/publish --client nova --report report.md";

function toolStepCall(
  more: Partial<ToolCallDetail> = {},
  attempt = 1,
): ToolCallDetail {
  return toolCall({
    name: "reports/publish",
    caller: {
      kind: "flow",
      taskId: TASK_ID,
      runId: RUN_ID,
      stepSeq: 1,
      attempt,
      flow: "client-report",
    },
    given: {
      values: { client: ["nova"], report: ["report.md"] },
      arguments: [],
      masked: { values: [], arguments: false },
    },
    startedAt: "2026-12-18T10:00:00.000Z",
    endedAt: "2026-12-18T10:00:04.000Z",
    runsIn: "~/Verdikt/worktrees/platform/report",
    ...more,
  });
}

async function* callFollowed(call: ToolCallDetail, text: string) {
  yield await Promise.resolve({
    call,
    lines: text === "" ? [] : [{ n: 0, stream: "out", text }],
    dropped: 0,
    next: 1,
  });
}

function openToolStep({
  status,
  calls,
  text = "",
}: {
  status:
    | "running"
    | "suspended"
    | "success"
    | "failed"
    | "canceled"
    | "interrupted";
  calls: ToolCallDetail[];
  text?: string;
}): void {
  const run: FlowRun = {
    ...RUN,
    steps: RUN.steps.map((step) =>
      step.kind === "script" ? { ...TOOL_STEP, status } : step,
    ),
  };
  host.runStep.mockResolvedValue({ run, seq: 1, taskId: TASK_ID });
  host.launch.mockReturnValue(new Promise(() => undefined));
  host.taskCalls.mockResolvedValue({ calls });
  const [call] = calls;
  if (call !== undefined) {
    host.watchCall.mockResolvedValue(callFollowed(call, text));
  }
  openStep({
    tasks: [task()],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
}

it("reads a tool step that passed: its folder, the command with its values, its output, its exit code and how long it took", async () => {
  openToolStep({
    status: "success",
    calls: [toolStepCall()],
    text: "Uploaded the report of nova",
  });

  const log = await screen.findByRole("log", { name: "reports/publish log" });
  await vi.waitFor(() => {
    expect(log).toHaveTextContent("Uploaded the report of nova");
  });
  expect(log).toHaveTextContent("~/Verdikt/worktrees/platform/report");
  expect(log).toHaveTextContent(COMMAND);
  expect(log).toHaveTextContent("Exited with code 0");
  expect(screen.getByText("exit 0 · 4s")).toBeVisible();
  expect(host.step).not.toHaveBeenCalled();
});

it("says a tool step waits for its answer in the header, with its command and nothing of an end", async () => {
  openToolStep({
    status: "suspended",
    calls: [
      toolStepCall({
        status: "waiting",
        ending: null,
        exitCode: null,
        startedAt: null,
        endedAt: null,
      }),
    ],
  });

  const log = await screen.findByRole("log", { name: "reports/publish log" });
  expect(log).toHaveTextContent(COMMAND);
  expect(
    within(screen.getByRole("banner")).getByRole("img", {
      name: "Needs input",
    }),
  ).toBeVisible();
  expect(screen.getByText(/^running/u)).toBeVisible();
  expect(log).not.toHaveTextContent("Exited");
});

it("says a tool step the person refused did not run, without an exit code", async () => {
  openToolStep({
    status: "failed",
    calls: [
      toolStepCall({
        status: "refused",
        ending: "refused",
        exitCode: null,
        startedAt: null,
        failure: "You chose not to run it.",
      }),
    ],
  });

  const log = await screen.findByRole("log", { name: "reports/publish log" });
  await vi.waitFor(() => {
    expect(log).toHaveTextContent("You chose not to run it.");
  });
  expect(log).not.toHaveTextContent("Exited");
  expect(screen.getByText("not run")).toBeVisible();
});

it("shows a tool step at work, not asking, between its call and its start", async () => {
  openToolStep({
    status: "running",
    calls: [
      toolStepCall({
        status: "waiting",
        ending: null,
        exitCode: null,
        startedAt: null,
        endedAt: null,
      }),
    ],
  });

  await screen.findByRole("log", { name: "reports/publish log" });
  expect(
    within(screen.getByRole("banner")).getByRole("img", { name: "Working" }),
  ).toBeVisible();
});

it.each([
  { status: "canceled", marks: 0 },
  { status: "interrupted", marks: 1 },
] as const)(
  "marks a refused tool step that is $status as the sidebar does",
  async ({ status, marks }) => {
    openToolStep({
      status,
      calls: [
        toolStepCall({
          status: "refused",
          ending: "refused",
          exitCode: null,
          startedAt: null,
          failure: "Its run stopped.",
        }),
      ],
    });

    await screen.findByRole("log", { name: "reports/publish log" });
    expect(screen.getByText("not run")).toBeVisible();
    expect(
      within(screen.getByRole("banner")).queryAllByRole("img", {
        name: "Failed",
      }),
    ).toHaveLength(marks);
  },
);

it("shows the command of a tool step before its call, and not the call of the attempt before", async () => {
  openToolStep({
    status: "running",
    calls: [toolStepCall({ status: "failed" }, 0)],
  });

  const log = await screen.findByRole("log", { name: "reports/publish log" });
  await vi.waitFor(() => {
    expect(log).not.toHaveTextContent("Exited");
  });
  expect(log).toHaveTextContent(COMMAND);
  expect(screen.getByText("running")).toBeVisible();
});

it("says why a tool step failed before it called its tool", async () => {
  const failed = structuredClone(CHECKED_TWICE) as StepsOfRun;
  const last = failed.steps[0]?.stepRuns[0]?.attempts.at(-1);
  if (last !== undefined) last.failure = "reports/publish does not exist.";
  host.stepsOfRun.mockResolvedValue(failed);
  openToolStep({ status: "failed", calls: [] });

  const log = await screen.findByRole("log", { name: "reports/publish log" });
  await vi.waitFor(() => {
    expect(log).toHaveTextContent("reports/publish does not exist.");
  });
  expect(screen.getByText("did not start")).toBeVisible();
});
