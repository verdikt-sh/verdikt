import type {
  MemberTaskView,
  PickUpRepo,
  Session,
  Task,
  TaskList,
  TaskRun,
  TaskRunStep,
} from "@repo/sdk";
import { QueryClient } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { orpc } from "~/lib/host";
import { taskListQuery, taskRunsQuery } from "~/lib/host-queries";
import {
  leavePutDownTask,
  leaveTaskWithoutNewSession,
} from "~/lib/put-down-task";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<TaskList>>(),
  memberTask: vi.fn<() => Promise<MemberTaskView>>(),
  pickUpRepo: vi.fn<(input: { taskId: string }) => Promise<PickUpRepo>>(),
}));

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    task: { list: host.list },
    team: { task: host.memberTask, pickUpRepo: host.pickUpRepo },
  }),
);

const TASK = "0190a4c0-0000-7000-8000-000000000001";
const SESSION = "0190a4c0-0000-7000-9000-000000000001";
const NEW_SESSION = "0190a4c0-0000-7000-9000-000000000002";
const STEP = `/tasks/${TASK}/runs/run-1/steps/1`;

const MEMBER_TASK: NonNullable<MemberTaskView> = {
  task: {
    taskId: TASK,
    title: "SSO for the console",
    repoName: "platform",
    repoRemote: null,
    branch: "lea/sso-for-the-console",
    createdAt: "2026-11-20T10:00:00.000Z",
    archivedAt: null,
  },
  member: { id: "lea", name: "Léa Moreau" },
  activity: null,
  documents: [],
  next: 1,
};

const PICKED_UP: Task = {
  id: TASK,
  title: "SSO for the console",
  orgId: null,
  pinned: false,
  pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
  sessions: [],
  repoName: "platform",
  branch: null,
  worktree: {
    kind: "worktree",
    status: "ready",
    path: "/repos/platform",
    failure: null,
  },
  state: "on",
};

const OWN: Task = {
  ...PICKED_UP,
  pickedUp: null,
  sessions: [sessionOf(SESSION)],
};

function sessionOf(id: string): Session {
  return {
    id,
    title: "Write the tests",
    status: "idle",
    markedUnread: false,
    state: "on",
    lastActiveAt: "2026-11-20T10:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  };
}

function listOf(...tasks: Task[]): TaskList {
  return {
    tasks,
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  };
}

function clientBehind(...tasks: Task[]): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, listOf(...tasks));
  void queryClient.invalidateQueries({ queryKey: taskListQuery().queryKey });
  return queryClient;
}

async function open(
  path: string,
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }),
): Promise<string> {
  const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({});
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId/sessions/$sessionId",
        beforeLoad: leavePutDownTask,
        component: () => <p>The session</p>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId",
        beforeLoad: leavePutDownTask,
        component: () => <p>The task</p>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId/runs/$runId/steps/$seq",
        beforeLoad: leavePutDownTask,
        component: () => <p>The step</p>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/board/tasks/$taskId",
        component: () => <p>The member task</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { queryClient },
  });
  const view = render(<RouterProvider router={router} />);
  await screen.findByText(/The session|The step|The task|The member task/u);
  const opened = router.state.location.pathname;
  view.unmount();
  return opened;
}

beforeEach(() => {
  host.list.mockReset();
  host.memberTask.mockReset();
  host.memberTask.mockResolvedValue(MEMBER_TASK);
  host.pickUpRepo.mockReset();
  host.pickUpRepo.mockResolvedValue({ repo: null, settled: false });
});

it("opens the member task on the Board in place of a session of a task put down", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  await expect(open(`/tasks/${TASK}/sessions/${SESSION}`)).resolves.toBe(
    `/board/tasks/${TASK}`,
  );
});

it("opens the session of a task still picked up, without asking for the member task", async () => {
  host.list.mockResolvedValue({
    tasks: [PICKED_UP],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  await expect(open(`/tasks/${TASK}/sessions/${SESSION}`)).resolves.toBe(
    `/tasks/${TASK}/sessions/${SESSION}`,
  );
  expect(host.memberTask).not.toHaveBeenCalled();
});

it("stays on the session of a task that is neither listed nor a member task", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  host.memberTask.mockResolvedValue(null);

  await expect(open(`/tasks/${TASK}/sessions/${SESSION}`)).resolves.toBe(
    `/tasks/${TASK}/sessions/${SESSION}`,
  );
});

it("stays on the session when the task list cannot be read", async () => {
  host.list.mockRejectedValue(new Error("no"));

  await expect(open(`/tasks/${TASK}/sessions/${SESSION}`)).resolves.toBe(
    `/tasks/${TASK}/sessions/${SESSION}`,
  );
});

async function openNewSession(
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }),
): Promise<string> {
  const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({});
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId/new-session",
        beforeLoad: leaveTaskWithoutNewSession,
        component: () => <p>New session</p>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId",
        component: () => <p>The task</p>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/board/tasks/$taskId",
        component: () => <p>The member task</p>,
      }),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK}/new-session`],
    }),
    context: { queryClient },
  });
  const view = render(<RouterProvider router={router} />);
  await screen.findByText(/New session|The task|The member task/u);
  const opened = router.state.location.pathname;
  view.unmount();
  return opened;
}

it("sends the new session page of a picked-up task its member archived or removed back to the task", async () => {
  for (const memberTaskState of ["archived", "gone"] as const) {
    host.list.mockResolvedValue({
      tasks: [
        {
          ...PICKED_UP,
          state: "off",
          pickedUp: { memberName: "Léa Moreau", memberTaskState },
        },
      ],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });

    await expect(openNewSession()).resolves.toBe(`/tasks/${TASK}`);
  }
});

it("opens the new session page of a task picked up and still going", async () => {
  host.list.mockResolvedValue({
    tasks: [PICKED_UP],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  await expect(openNewSession()).resolves.toBe(`/tasks/${TASK}/new-session`);
});

it("opens the new session page of a member task that is not in the sidebar", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });

  await expect(openNewSession()).resolves.toBe(`/tasks/${TASK}/new-session`);
  expect(host.pickUpRepo).toHaveBeenCalledWith({ taskId: TASK });
});

it("sends the new session page of a member task archived meanwhile to the member task", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  host.memberTask.mockResolvedValue({
    ...MEMBER_TASK,
    task: { ...MEMBER_TASK.task, archivedAt: "2026-11-25T10:00:00.000Z" },
  });

  await expect(openNewSession()).resolves.toBe(`/board/tasks/${TASK}`);
});

it("stays on the session being started on a member task the list does not hold yet", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const queryClient = new QueryClient();
  const start = queryClient.getMutationCache().build(queryClient, {
    mutationKey: orpc.team.pickUp.mutationKey(),
    mutationFn: () => new Promise(() => undefined),
  });
  void start.execute({ taskId: TASK });

  await expect(
    open(`/tasks/${TASK}/sessions/${SESSION}`, queryClient),
  ).resolves.toBe(`/tasks/${TASK}/sessions/${SESSION}`);
});

it("opens a task of one's own, a session the list holds, and a new one while the list is read again", async () => {
  host.list.mockReturnValue(new Promise(() => undefined));

  await expect(open(`/tasks/${TASK}`, clientBehind(OWN))).resolves.toBe(
    `/tasks/${TASK}`,
  );
  await expect(
    open(`/tasks/${TASK}/sessions/${SESSION}`, clientBehind(OWN)),
  ).resolves.toBe(`/tasks/${TASK}/sessions/${SESSION}`);
  await expect(openNewSession(clientBehind(OWN))).resolves.toBe(
    `/tasks/${TASK}/new-session`,
  );
});

it("reads again a list left behind that nothing on screen reads", async () => {
  const queryClient = clientBehind(OWN);
  host.list.mockResolvedValue(listOf({ ...OWN, title: "Renamed" }));

  await open(`/tasks/${TASK}/sessions/${SESSION}`, queryClient);

  await vi.waitFor(() => {
    expect(
      queryClient.getQueryData(taskListQuery().queryKey)?.tasks[0]?.title,
    ).toBe("Renamed");
  });
});

it("opens the member task in place of a session of a task put down since the list was read", async () => {
  host.list.mockResolvedValue(listOf());

  await expect(
    open(`/tasks/${TASK}/sessions/${SESSION}`, clientBehind(PICKED_UP)),
  ).resolves.toBe(`/board/tasks/${TASK}`);
});

it("finds a task that entered the list since it was read, without asking for the member task", async () => {
  host.list.mockResolvedValue(listOf(OWN));

  await expect(
    open(`/tasks/${TASK}/sessions/${SESSION}`, clientBehind()),
  ).resolves.toBe(`/tasks/${TASK}/sessions/${SESSION}`);
  expect(host.memberTask).not.toHaveBeenCalled();
});

it("decides on the new session page of a picked-up task from the list as it is now", async () => {
  const ended: Task = {
    ...PICKED_UP,
    state: "off",
    pickedUp: { memberName: "Léa Moreau", memberTaskState: "archived" },
  };

  host.list.mockResolvedValue(listOf(ended));
  await expect(openNewSession(clientBehind(PICKED_UP))).resolves.toBe(
    `/tasks/${TASK}`,
  );

  host.list.mockResolvedValue(listOf(PICKED_UP));
  await expect(openNewSession(clientBehind(ended))).resolves.toBe(
    `/tasks/${TASK}/new-session`,
  );
});

function stepIn(
  sessionId: string,
  { seq, variants }: Pick<TaskRunStep, "seq" | "variants">,
): TaskRunStep {
  return {
    seq,
    stepId: `step-${seq}`,
    workflow: null,
    round: 0,
    looped: false,
    earlierSessionIds: [],
    sub: null,
    kept: false,
    variants,
    keepFailure: null,
    status: "success",
    target: { kind: "session", sessionId },
    item: null,
    lane: null,
    workspace: "shared",
    merge: null,
    join: null,
    resolving: null,
    agent: "claude",
  };
}

function runWithVariant(sessionId: string): TaskRun {
  return {
    agent: "claude",
    taskId: TASK,
    runId: "run-1",
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 1,
    stepCount: 2,
    outputs: [],
    steps: [
      stepIn("archived-since", { seq: 0, variants: null }),
      stepIn(sessionId, {
        seq: 1,
        variants: [
          {
            seq: 1,
            rank: 1,
            label: "terse",
            kept: "not-kept",
            status: "success",
            skill: null,
            model: null,
            dir: null,
            documents: null,
            budget: null,
            budgetReached: false,
            failure: null,
            worktree: null,
          },
        ],
      }),
    ],
  };
}

function clientWithRun(run: TaskRun | null): QueryClient {
  const queryClient = clientBehind(OWN);
  if (run !== null) {
    queryClient.setQueryData(taskRunsQuery(["another", TASK]).queryKey, {
      runs: [run],
    });
  }
  return queryClient;
}

async function openAroundTheRead(
  path: string,
  queryClient: QueryClient,
): Promise<{ before: string | null; after: string }> {
  const reading = Promise.withResolvers<TaskList>();
  host.list.mockReturnValue(reading.promise);
  let landed: string | null = null;
  const opened = open(path, queryClient).then((at) => {
    landed = at;
    return at;
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  const before = landed;
  reading.resolve(
    listOf({ ...OWN, sessions: [SESSION, NEW_SESSION].map(sessionOf) }),
  );
  return { before, after: await opened };
}

it("waits for the list to open a session the list it holds lacks", async () => {
  const path = `/tasks/${TASK}/sessions/${NEW_SESSION}`;

  await expect(openAroundTheRead(path, clientBehind(OWN))).resolves.toEqual({
    before: null,
    after: path,
  });
});

it("opens a step at once when the list holds the sessions of the variants of its run", async () => {
  host.list.mockReturnValue(new Promise(() => undefined));

  await expect(
    open(STEP, clientWithRun(runWithVariant(SESSION))),
  ).resolves.toBe(STEP);
});

it("waits for the list to open a step whose run has a variant in a session the list lacks", async () => {
  await expect(
    openAroundTheRead(STEP, clientWithRun(runWithVariant(NEW_SESSION))),
  ).resolves.toEqual({ before: null, after: STEP });
});

it("waits for the list to open a step of a run the page has not read", async () => {
  await expect(openAroundTheRead(STEP, clientWithRun(null))).resolves.toEqual({
    before: null,
    after: STEP,
  });
});
