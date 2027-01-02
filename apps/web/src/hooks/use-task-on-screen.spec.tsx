import type { Task, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { useOnMemberDocuments } from "~/hooks/use-task-on-screen";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<TaskList>>(),
}));

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    task: { list: host.list },
  }),
);

const PICKED = "0190a4c0-0000-7000-8000-000000000001";
const MINE = "0190a4c0-0000-7000-8000-000000000002";
const SESSION = "0190a4c0-0000-7000-9000-000000000001";

let queryClient: QueryClient;
let seen: (boolean | null)[] = [];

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

const LIST: TaskList = {
  tasks: [
    task(PICKED, { memberName: "Léa Moreau", memberTaskState: "on" }),
    task(MINE, null),
  ],
  flowConversations: [],
  toolConversations: [],
  automationRuns: [],
};

function Probe() {
  seen.push(useOnMemberDocuments());
  return null;
}

async function openAt(path: string) {
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId/sessions/$sessionId",
        component: Probe,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/board/tasks/$taskId",
        staticData: { memberTask: true },
        component: Probe,
      }),
      createRoute({ getParentRoute: () => root, path: "/", component: Probe }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await act(() => router.load());
}

beforeEach(() => {
  host.list.mockReset();
  seen = [];
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
});

it("does not know whether a task's documents are the member's until the task list is in, then says they are on a picked-up task", async () => {
  const answer = Promise.withResolvers<TaskList>();
  host.list.mockReturnValue(answer.promise);
  await openAt(`/tasks/${PICKED}/sessions/${SESSION}`);
  expect(seen.at(-1)).toBeNull();

  await act(async () => {
    answer.resolve(LIST);
    await answer.promise;
  });

  await vi.waitFor(() => {
    expect(seen.at(-1)).toBe(true);
  });
  expect(seen).not.toContain(false);
});

it("says the documents are the task's own on a task of mine", async () => {
  queryClient.setQueryData(taskListQuery().queryKey, LIST);
  await openAt(`/tasks/${MINE}/sessions/${SESSION}`);

  expect(seen.at(-1)).toBe(false);
});

it("says the documents are the member's on a colleague's task on the Board, without the task list", async () => {
  await openAt(`/board/tasks/${PICKED}`);

  expect(seen.at(-1)).toBe(true);
});

it("says no task's documents are the member's off any task, without the task list", async () => {
  await openAt("/");

  expect(seen.at(-1)).toBe(false);
});
