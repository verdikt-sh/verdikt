import type { Task, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { useCreateTask } from "~/api/task.mutations";
import { useTaskList, useTaskListRereadWhile } from "~/api/task.queries";
import { taskListQuery } from "~/lib/host-queries";
import type { NewTask } from "~/lib/task-cache";
import { Route as AppRoute } from "~/routes/_app";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  create: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    agentProvider: {
      list: () => Promise.resolve({ agents: AGENTS }),
      models: () => new Promise(() => undefined),
    },
    tool: { groups: () => new Promise(() => undefined) },
    flow: { groups: () => new Promise(() => undefined) },
    preference: { get: () => new Promise(() => undefined) },
    repo: { list: () => new Promise(() => undefined) },
    server: { get: () => new Promise(() => undefined) },
    team: { pickUp: () => new Promise(() => undefined) },
    session: { start: () => Promise.resolve({}) },
    task: {
      list: () => host.list(),
      create: (input: unknown) => host.create(input),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

const CREATING = {
  kind: "worktree",
  status: "creating",
  path: null,
  failure: null,
} as const;
const READY = {
  kind: "worktree",
  status: "ready",
  path: "/w",
  failure: null,
} as const;
const FAILED = {
  kind: "worktree",
  status: "failed",
  path: null,
  failure: "unknown",
} as const;

function task(id: string, worktree: Task["worktree"]): Task {
  return {
    id,
    title: id,
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "platform",
    branch: null,
    worktree,
    state: "on",
  };
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  host.list.mockReset();
  host.create.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

type Loader = (args: { context: { queryClient: QueryClient } }) => unknown;

const loadApp = AppRoute.options.loader as unknown as Loader;

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function newTask(id: string): NewTask {
  return {
    id,
    prompt: "Fix",
    inputs: null,
    repoId: "0190a4c0-0000-7000-8000-0000000000aa",
    repoName: "platform",
    title: "Fix",
    worktreeKind: "worktree",
    orgId: null,
    from: "base",
    startRef: null,
    withoutTools: [],
    askToolsOf: [],
    session: {
      id: id.replace("-8000-", "-9000-"),
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    },
    labels: [],
  };
}

it("reads the tasks once, and sets no timer while no worktree is being made", async () => {
  host.list.mockResolvedValue({
    tasks: [task("a", READY), task("b", FAILED)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const { result } = renderHook(() => useTaskList(), { wrapper });

  await vi.waitFor(() => {
    expect(result.current.data?.tasks).toHaveLength(2);
  });
  await act(() => vi.advanceTimersByTimeAsync(5000));

  expect(host.list).toHaveBeenCalledOnce();
});

it("reads the tasks again every second while a worktree a reload left behind is being made, and stops once it is not", async () => {
  const answers: TaskList[] = [
    {
      tasks: [task("a", CREATING)],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    {
      tasks: [task("a", CREATING)],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
    {
      tasks: [task("a", READY)],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    },
  ];
  host.list.mockImplementation(() =>
    Promise.resolve(
      answers.shift() ?? {
        tasks: [task("a", READY)],
        flowConversations: [],
        toolConversations: [],
        automationRuns: [],
      },
    ),
  );
  renderHook(() => useTaskList(), { wrapper });

  await act(() => vi.advanceTimersByTimeAsync(5000));

  expect(host.list).toHaveBeenCalledTimes(3);
});

it("shows the worktree of a task that is ready while another still waits for its own", async () => {
  const [slow, quick] = [
    "0190a4c0-0000-7000-8000-000000000001",
    "0190a4c0-0000-7000-8000-000000000002",
  ];
  const worktree = {
    kind: "worktree",
    status: "ready",
    path: "/worktrees/fix",
    failure: null,
  };
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  host.create
    .mockReturnValueOnce(new Promise(() => undefined))
    .mockResolvedValueOnce({ id: quick, branch: "ada/fix", worktree });
  const { result } = renderHook(
    () => ({
      list: useTaskList(),
      slow: useCreateTask(),
      quick: useCreateTask(),
    }),
    { wrapper },
  );
  await vi.waitFor(() => {
    expect(result.current.list.data).toBeDefined();
  });

  act(() => {
    result.current.slow.mutate(newTask(slow));
  });
  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledOnce();
  });
  act(() => {
    result.current.quick.mutate(newTask(quick));
  });

  await vi.waitFor(() => {
    expect(
      result.current.list.data?.tasks.map((listed) => [
        listed.id,
        listed.title,
        listed.worktree.status,
      ]),
    ).toEqual([
      [quick, "Fix", "ready"],
      [slow, "Fix", "creating"],
    ]);
  });
});

it("does not read the tasks again while the page itself is creating one", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  host.create.mockReturnValue(new Promise(() => undefined));
  const { result } = renderHook(
    () => ({ list: useTaskList(), create: useCreateTask() }),
    { wrapper },
  );
  await vi.waitFor(() => {
    expect(result.current.list.data).toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
  });

  act(() => {
    result.current.create.mutate(
      newTask("0190a4c0-0000-7000-8000-000000000001"),
    );
  });
  await vi.waitFor(() => {
    expect(result.current.list.data?.tasks[0]?.worktree?.status).toBe(
      "creating",
    );
  });
  await act(() => vi.advanceTimersByTimeAsync(5000));

  expect(host.list).toHaveBeenCalledOnce();
});

it("reads the tasks again every second while asked to, and stops once no longer asked", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { result, rerender } = renderHook(
    ({ waiting }: { waiting: boolean }) => {
      useTaskListRereadWhile(waiting);
      return useTaskList();
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
      initialProps: { waiting: false },
    },
  );
  await vi.waitFor(() => {
    expect(result.current.data).toEqual({
      tasks: [],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
  });
  expect(host.list).toHaveBeenCalledOnce();

  rerender({ waiting: true });
  await vi.waitFor(() => {
    expect(host.list).toHaveBeenCalledTimes(2);
  });
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(host.list).toHaveBeenCalledTimes(3);

  rerender({ waiting: false });
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(host.list).toHaveBeenCalledTimes(3);
});

it("lets a screen that opens read the tasks already read, without asking the host again", async () => {
  host.list.mockResolvedValue({
    tasks: [task("a", READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const shared = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result: shown } = renderHook(() => useTaskList(), {
    wrapper: shared,
  });
  await vi.waitFor(() => {
    expect(shown.current.data?.tasks).toHaveLength(1);
  });

  const { result: opened } = renderHook(() => useTaskList(), {
    wrapper: shared,
  });
  await act(() => vi.advanceTimersByTimeAsync(100));

  expect(opened.current.data?.tasks).toHaveLength(1);
  expect(host.list).toHaveBeenCalledOnce();
});

it("still reads the tasks again when they are marked out of date", async () => {
  host.list.mockResolvedValue({
    tasks: [task("a", READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const shared = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useTaskList(), { wrapper: shared });
  await vi.waitFor(() => {
    expect(result.current.data?.tasks).toHaveLength(1);
  });

  await act(() =>
    queryClient.invalidateQueries({ queryKey: taskListQuery().queryKey }),
  );

  expect(host.list).toHaveBeenCalledTimes(2);
});

it("reads the tasks on the way into the app only while they are not read yet or marked out of date", async () => {
  host.list.mockResolvedValue({
    tasks: [task("a", READY)],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  loadApp({ context: { queryClient } });
  await vi.waitFor(() => {
    expect(queryClient.getQueryData(taskListQuery().queryKey)).toBeDefined();
  });
  loadApp({ context: { queryClient } });
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  loadApp({ context: { queryClient } });
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(host.list).toHaveBeenCalledOnce();

  await queryClient.invalidateQueries({
    queryKey: taskListQuery().queryKey,
    refetchType: "none",
  });
  loadApp({ context: { queryClient } });
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(host.list).toHaveBeenCalledTimes(2);
});
