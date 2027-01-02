import type { Task, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useStartMemberSession } from "~/api/team.mutations";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  pickUp: vi.fn<(input: unknown) => Promise<unknown>>(),
  createSession: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: { list: () => host.list() },
    team: { pickUp: (input: unknown) => host.pickUp(input) },
    session: {
      create: (input: unknown) => host.createSession(input),
      start: () => Promise.resolve({}),
    },
    server: { get: () => new Promise(() => undefined) },
    preference: { get: () => new Promise(() => undefined) },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const MINE_ID = "0190a4c0-0000-7000-8000-000000000001";
const PICKED_UP_ID = "0190a4c0-0000-7000-8000-0000000000c1";
const REPO_ID = "0190a4c0-0000-7000-8000-0000000000aa";

const MINE: Task = {
  id: MINE_ID,
  title: "Dark mode",
  orgId: null,
  pinned: false,
  pickedUp: null,
  sessions: [],
  repoName: "widget",
  branch: null,
  worktree: {
    kind: "worktree",
    status: "ready",
    path: "/repos/platform",
    failure: null,
  },
  state: "on",
};

const SESSION = {
  id: "0190a4c0-0000-7000-9000-0000000000c1",
  taskId: PICKED_UP_ID,
  prompt: "Review the plan",
  inputs: null,
  from: "base",
  withoutTools: [] as string[],
  askToolsOf: [] as string[],
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
} as const;

const START = {
  taskId: PICKED_UP_ID,
  repoId: REPO_ID,
  title: "Fix the login",
  memberName: "Léa Moreau",
  repoName: "platform",
  session: SESSION,
} as const;

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function tasks(): Task[] {
  return (
    queryClient.getQueryData<TaskList>(taskListQuery().queryKey)?.tasks ?? []
  );
}

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData<TaskList>(taskListQuery().queryKey, {
    tasks: [MINE],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
});

it("shows the task of the member at once, with its session, then asks the host to pick it up and to create the session", async () => {
  const picked = Promise.withResolvers<unknown>();
  host.pickUp.mockReturnValue(picked.promise);
  host.createSession.mockReturnValue(new Promise(() => undefined));
  const { result } = renderHook(() => useStartMemberSession(), { wrapper });

  act(() => {
    result.current.mutate(START);
  });

  await vi.waitFor(() => {
    expect(tasks().map(({ id }) => id)).toEqual([PICKED_UP_ID, MINE_ID]);
  });
  expect(tasks().at(0)).toMatchObject({
    title: "Fix the login",
    repoName: "platform",
    pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
    worktree: { status: "creating" },
    sessions: [{ id: SESSION.id, title: "Review the plan", state: "on" }],
  });
  expect(host.createSession).not.toHaveBeenCalled();
  expect(host.pickUp).toHaveBeenCalledWith({
    taskId: PICKED_UP_ID,
    repoId: REPO_ID,
  });

  picked.resolve({});
  await vi.waitFor(() => {
    expect(host.createSession).toHaveBeenCalledWith(SESSION);
  });
});

it("takes the task away when the host refuses", async () => {
  host.pickUp.mockRejectedValue(new Error("TEAM.PICK_UP_REPO_UNKNOWN"));
  const { result } = renderHook(() => useStartMemberSession(), { wrapper });

  await act(async () => {
    await result.current.mutateAsync(START).catch(() => undefined);
  });

  expect(tasks().map(({ id }) => id)).toEqual([MINE_ID]);
});
