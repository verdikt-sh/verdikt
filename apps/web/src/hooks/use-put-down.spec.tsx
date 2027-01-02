import { ORPCError } from "@orpc/client";
import type { Task, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { usePutDown } from "~/hooks/use-put-down";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  putDown: vi.fn<(input: { taskId: string }) => Promise<null>>(),
  notify: vi.fn<(code: string) => void>(),
}));

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    team: { putDown: host.putDown },
  }),
);

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

const PICKED = "0190a4c0-0000-7000-8000-000000000001";
const OTHER = "0190a4c0-0000-7000-8000-000000000002";
const SESSION = "0190a4c0-0000-7000-9000-000000000001";

let queryClient: QueryClient;
let putDown: (task: Task) => void = () => undefined;

function task(id: string, pickedUp: Task["pickedUp"]): Task {
  return {
    id,
    title: "SSO for the console",
    orgId: null,
    pinned: false,
    pickedUp,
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
}

const PICKED_TASK = task(PICKED, {
  memberName: "Léa Moreau",
  memberTaskState: "on",
});
const MY_TASK = task(OTHER, null);

function Hooked() {
  putDown = usePutDown();
  return <Outlet />;
}

function openAt(path: string) {
  const root = createRootRoute({ component: Hooked });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/tasks/$taskId" }),
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId/sessions/$sessionId",
      }),
      createRoute({ getParentRoute: () => root, path: "/board/tasks/$taskId" }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function listed(): string[] | undefined {
  return queryClient
    .getQueryData<TaskList>(taskListQuery().queryKey)
    ?.tasks.map(({ id }) => id);
}

beforeEach(() => {
  host.putDown.mockReset();
  host.notify.mockReset();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [MY_TASK, PICKED_TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
});

it("puts the task down on the host, takes it out of the sidebar at once, and shows its board page once the host agrees when it was on screen", async () => {
  const answer = Promise.withResolvers<null>();
  host.putDown.mockReturnValue(answer.promise);
  const router = openAt(`/tasks/${PICKED}/sessions/${SESSION}`);
  await act(() => router.load());

  act(() => {
    putDown(PICKED_TASK);
  });

  await vi.waitFor(() => {
    expect(host.putDown).toHaveBeenCalledWith({ taskId: PICKED });
  });
  expect(listed()).toEqual([OTHER]);
  expect(router.state.location.pathname).toBe(
    `/tasks/${PICKED}/sessions/${SESSION}`,
  );

  act(() => {
    answer.resolve(null);
  });

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/board/tasks/${PICKED}`);
  });
});

it("stays on the task and says why when the host refuses to put it down", async () => {
  host.putDown.mockRejectedValue(
    new ORPCError("TEAM.NOT_PICKED_UP", { message: "TEAM.NOT_PICKED_UP" }),
  );
  const router = openAt(`/tasks/${PICKED}/sessions/${SESSION}`);
  await act(() => router.load());

  act(() => {
    putDown(PICKED_TASK);
  });

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("TEAM.NOT_PICKED_UP");
  });
  expect(router.state.location.pathname).toBe(
    `/tasks/${PICKED}/sessions/${SESSION}`,
  );
  expect(listed()).toEqual([OTHER, PICKED]);
});

it("stays where the user is when another task is on screen", async () => {
  host.putDown.mockResolvedValue(null);
  const router = openAt(`/tasks/${OTHER}`);
  await act(() => router.load());

  act(() => {
    putDown(PICKED_TASK);
  });

  await vi.waitFor(() => {
    expect(host.putDown).toHaveBeenCalledWith({ taskId: PICKED });
  });
  expect(router.state.location.pathname).toBe(`/tasks/${OTHER}`);
});

it("brings the task back and says something went wrong when the host fails without a code", async () => {
  host.putDown.mockRejectedValue(new Error("no"));
  const router = openAt(`/tasks/${OTHER}`);
  await act(() => router.load());

  act(() => {
    putDown(PICKED_TASK);
  });

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  expect(listed()).toEqual([OTHER, PICKED]);
});
