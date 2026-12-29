import type { MemberTaskView, PickUpRepo, Task, TaskList } from "@repo/sdk";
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
import { taskListQuery } from "~/lib/host-queries";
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

const OWN: Task = { ...PICKED_UP, pickedUp: null };

function listOf(...tasks: Task[]): TaskList {
  return { tasks, flowConversations: [], toolConversations: [] };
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
        path: "/board/tasks/$taskId",
        component: () => <p>The member task</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
    context: { queryClient },
  });
  const view = render(<RouterProvider router={router} />);
  await screen.findByText(/The session|The member task/u);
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
    });

    await expect(openNewSession()).resolves.toBe(`/tasks/${TASK}`);
  }
});

it("opens the new session page of a task picked up and still going", async () => {
  host.list.mockResolvedValue({
    tasks: [PICKED_UP],
    flowConversations: [],
    toolConversations: [],
  });

  await expect(openNewSession()).resolves.toBe(`/tasks/${TASK}/new-session`);
});

it("opens the new session page of a member task that is not in the sidebar", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });

  await expect(openNewSession()).resolves.toBe(`/tasks/${TASK}/new-session`);
  expect(host.pickUpRepo).toHaveBeenCalledWith({ taskId: TASK });
});

it("sends the new session page of a member task archived meanwhile to the member task", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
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

it("opens a session, and a new one, of a task of one's own while the list is read again", async () => {
  host.list.mockReturnValue(new Promise(() => undefined));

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
