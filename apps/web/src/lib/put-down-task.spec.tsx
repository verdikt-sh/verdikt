import type { MemberTaskView, Task, TaskList } from "@repo/sdk";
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

import {
  leavePutDownTask,
  leaveTaskWithoutNewSession,
} from "~/lib/put-down-task";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<TaskList>>(),
  memberTask: vi.fn<() => Promise<MemberTaskView>>(),
}));

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    task: { list: host.list },
    team: { task: host.memberTask },
  }),
);

const TASK = "0190a4c0-0000-7000-8000-000000000001";
const SESSION = "0190a4c0-0000-7000-9000-000000000001";

const MEMBER_TASK: MemberTaskView = {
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

async function open(path: string): Promise<string> {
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
    context: {
      queryClient: new QueryClient({
        defaultOptions: { queries: { retry: false } },
      }),
    },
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
});

it("opens the member task on the Board in place of a session of a task put down", async () => {
  host.list.mockResolvedValue({ tasks: [], flowConversations: [] });

  await expect(open(`/tasks/${TASK}/sessions/${SESSION}`)).resolves.toBe(
    `/board/tasks/${TASK}`,
  );
});

it("opens the session of a task still picked up, without asking for the member task", async () => {
  host.list.mockResolvedValue({ tasks: [PICKED_UP], flowConversations: [] });

  await expect(open(`/tasks/${TASK}/sessions/${SESSION}`)).resolves.toBe(
    `/tasks/${TASK}/sessions/${SESSION}`,
  );
  expect(host.memberTask).not.toHaveBeenCalled();
});

it("stays on the session of a task that is neither listed nor a member task", async () => {
  host.list.mockResolvedValue({ tasks: [], flowConversations: [] });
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

async function openNewSession(): Promise<string> {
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
    context: {
      queryClient: new QueryClient({
        defaultOptions: { queries: { retry: false } },
      }),
    },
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
    });

    await expect(openNewSession()).resolves.toBe(`/tasks/${TASK}`);
  }
});

it("opens the new session page of a task picked up and still going", async () => {
  host.list.mockResolvedValue({ tasks: [PICKED_UP], flowConversations: [] });

  await expect(openNewSession()).resolves.toBe(`/tasks/${TASK}/new-session`);
});

it("sends the new session page of a task put down to the member task", async () => {
  host.list.mockResolvedValue({ tasks: [], flowConversations: [] });

  await expect(openNewSession()).resolves.toBe(`/board/tasks/${TASK}`);
});
