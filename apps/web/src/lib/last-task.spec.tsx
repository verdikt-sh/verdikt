import { QueryClient } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { automation, occurrence } from "~/__tests__/automations";
import { taskListQuery } from "~/lib/host-queries";
import { landOnLastTask, rememberLastPlace } from "~/lib/last-task";
import { recentPlaces } from "~/lib/recent-places";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  server: vi.fn<() => Promise<unknown>>(),
  preferences: vi.fn<() => Promise<unknown>>(),
  automations: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: { list: () => host.list() },
    automation: { list: () => host.automations() },
    server: { get: () => host.server() },
    preference: { get: () => host.preferences() },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const FIRST = "0190a4c0-0000-7000-8000-0000000000a1";
const SECOND = "0190a4c0-0000-7000-8000-0000000000a2";
const PINNED = "0190a4c0-0000-7000-8000-0000000000a3";
const GONE = "0190a4c0-0000-7000-8000-0000000000ff";
const SESSION = "0190a4c0-0000-7000-8000-0000000000b1";
const SESSION_GONE = "0190a4c0-0000-7000-8000-0000000000bf";
const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

function task(id: string, pinned = false) {
  return {
    id,
    title: id,
    orgId: null as string | null,
    pinned,
    pickedUp: null,
    sessions: [] as { id: string }[],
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

function taskWithSession(id: string, sessionId: string) {
  return { ...task(id), sessions: [{ id: sessionId }] };
}

function inNorthwind(): void {
  host.server.mockResolvedValue({
    connections: [{ orgId: NORTHWIND }],
    shown: NORTHWIND,
  });
  host.preferences.mockResolvedValue({ currentOrganisation: NORTHWIND });
}

beforeEach(() => {
  host.list.mockReset();
  host.server.mockReset();
  host.server.mockResolvedValue({ connections: [] });
  host.preferences.mockReset();
  host.preferences.mockResolvedValue({ currentOrganisation: null });
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

async function openApp(queryClient = newQueryClient()): Promise<string> {
  const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()(
    {},
  );
  const homeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    loader: landOnLastTask,
  });
  const taskRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks/$taskId",
    component: () => <p>Task view</p>,
  });
  const sessionRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks/$taskId/sessions/$sessionId",
    component: () => <p>Session view</p>,
  });
  const newTaskRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/new-task",
    component: () => <p>New task</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      homeRoute,
      taskRoute,
      sessionRoute,
      newTaskRoute,
    ]),
    history: createMemoryHistory(),
    context: { queryClient },
  });
  const view = render(<RouterProvider router={router} />);
  await screen.findByText(/Task view|Session view|New task/);
  const opened = router.state.location.pathname;
  view.unmount();
  return opened;
}

it("opens the task view of the task looked at last", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST), task(SECOND)],
    flowConversations: [],
    toolConversations: [],
  });
  rememberLastPlace({ taskId: SECOND, sessionId: null }, null);

  await expect(openApp()).resolves.toBe(`/tasks/${SECOND}`);
});

it("opens the session looked at last, in its task", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST), taskWithSession(SECOND, SESSION)],
    flowConversations: [],
    toolConversations: [],
  });
  rememberLastPlace({ taskId: SECOND, sessionId: SESSION }, null);

  await expect(openApp()).resolves.toBe(`/tasks/${SECOND}/sessions/${SESSION}`);
});

it("also adds each place it remembers to the recent places", () => {
  rememberLastPlace({ taskId: SECOND, sessionId: SESSION }, null);
  rememberLastPlace({ taskId: FIRST, sessionId: null }, null);

  expect(recentPlaces()).toEqual([
    { taskId: FIRST, sessionId: null },
    { taskId: SECOND, sessionId: SESSION },
  ]);
  expect(localStorage.getItem("verdikt:last-task:personal")).toBe(FIRST);
  expect(localStorage.getItem("verdikt:last-session:personal")).toBeNull();
});

it("opens the task view when the task view was looked at after a session", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST), taskWithSession(SECOND, SESSION)],
    flowConversations: [],
    toolConversations: [],
  });
  rememberLastPlace({ taskId: SECOND, sessionId: SESSION }, null);
  rememberLastPlace({ taskId: SECOND, sessionId: null }, null);

  await expect(openApp()).resolves.toBe(`/tasks/${SECOND}`);
});

it("opens the task view when the session looked at last is no longer in the task", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST), taskWithSession(SECOND, SESSION)],
    flowConversations: [],
    toolConversations: [],
  });
  rememberLastPlace({ taskId: SECOND, sessionId: SESSION_GONE }, null);

  await expect(openApp()).resolves.toBe(`/tasks/${SECOND}`);
});

it("opens the first task of the sidebar, pinned ones first, when none was looked at", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST), task(PINNED, true)],
    flowConversations: [],
    toolConversations: [],
  });

  await expect(openApp()).resolves.toBe(`/tasks/${PINNED}`);
});

it("opens the first task of the sidebar when the task looked at last no longer exists", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST), task(SECOND)],
    flowConversations: [],
    toolConversations: [],
  });
  rememberLastPlace({ taskId: GONE, sessionId: null }, null);

  await expect(openApp()).resolves.toBe(`/tasks/${FIRST}`);
});

it("opens the first task that is no run of an automation, whatever the title of the run", async () => {
  const automations = [
    automation({
      runs: [occurrence({ task: { id: FIRST, place: "live" } })],
    }),
  ];
  host.automations.mockResolvedValue({ automations });
  host.list.mockResolvedValue({
    tasks: [task(FIRST), task(SECOND)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [FIRST],
  });

  await expect(openApp()).resolves.toBe(`/tasks/${SECOND}`);
});

it("opens New task when there is no task", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  rememberLastPlace({ taskId: GONE, sessionId: null }, null);

  await expect(openApp()).resolves.toBe("/new-task");
});

it("opens the task looked at last, else New task, when the tasks cannot be read", async () => {
  host.list.mockRejectedValue(new Error("host lost"));

  await expect(openApp()).resolves.toBe("/new-task");

  rememberLastPlace({ taskId: SECOND, sessionId: null }, null);

  await expect(openApp()).resolves.toBe(`/tasks/${SECOND}`);
});

it("opens as if no task was looked at when the storage refuses to be read or written", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("storage refused");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("storage refused");
  });
  host.list.mockResolvedValue({
    tasks: [task(FIRST), task(SECOND)],
    flowConversations: [],
    toolConversations: [],
  });

  expect(() => {
    rememberLastPlace({ taskId: SECOND, sessionId: null }, null);
  }).not.toThrow();

  await expect(openApp()).resolves.toBe(`/tasks/${FIRST}`);
});

it("lands from the task list already read, without waiting for the host to answer again", async () => {
  const queryClient = newQueryClient();
  host.list.mockResolvedValueOnce({
    tasks: [task(FIRST), task(SECOND)],
    flowConversations: [],
    toolConversations: [],
  });
  await queryClient.query(taskListQuery());
  host.list.mockReturnValue(new Promise(() => undefined));
  rememberLastPlace({ taskId: SECOND, sessionId: null }, null);

  await expect(openApp(queryClient)).resolves.toBe(`/tasks/${SECOND}`);
  expect(host.list).toHaveBeenCalledTimes(1);
});

it("waits for the host when the task list already read is out of date, so it never lands on a task archived since", async () => {
  const queryClient = newQueryClient();
  host.list.mockResolvedValueOnce({
    tasks: [task(FIRST), task(SECOND)],
    flowConversations: [],
    toolConversations: [],
  });
  await queryClient.query(taskListQuery());
  await queryClient.invalidateQueries({ queryKey: taskListQuery().queryKey });
  host.list.mockResolvedValue({
    tasks: [task(FIRST)],
    flowConversations: [],
    toolConversations: [],
  });
  rememberLastPlace({ taskId: SECOND, sessionId: null }, null);

  await expect(openApp(queryClient)).resolves.toBe(`/tasks/${FIRST}`);
});

it("remembers the task looked at last in each space, and lands on the one of the space shown", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST), task(SECOND), { ...task(PINNED), orgId: NORTHWIND }],
    flowConversations: [],
    toolConversations: [],
  });
  rememberLastPlace({ taskId: SECOND, sessionId: null }, null);
  rememberLastPlace({ taskId: PINNED, sessionId: null }, NORTHWIND);

  await expect(openApp()).resolves.toBe(`/tasks/${SECOND}`);

  inNorthwind();

  await expect(openApp()).resolves.toBe(`/tasks/${PINNED}`);
});

it("lands only on a task of the space shown", async () => {
  inNorthwind();
  host.list.mockResolvedValue({
    tasks: [task(PINNED, true), task(FIRST)],
    flowConversations: [],
    toolConversations: [],
  });
  rememberLastPlace({ taskId: FIRST, sessionId: null }, null);

  await expect(openApp()).resolves.toBe("/new-task");
});
