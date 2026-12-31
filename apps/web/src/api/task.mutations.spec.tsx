import type { Task, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  useMoveTaskToOrganisation,
  useMoveTaskToPersonal,
  usePinTask,
  useRestoreConversationTask,
  useTurnTask,
} from "~/api/task.mutations";
import { openCommentCountsQuery, taskListQuery } from "~/lib/host-queries";
import { withOrganisation } from "~/lib/task-cache";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  turn: vi.fn<(input: unknown) => Promise<unknown>>(),
  pin: vi.fn<(input: unknown) => Promise<unknown>>(),
  unpin: vi.fn<(input: unknown) => Promise<unknown>>(),
  moveToOrganisation: vi.fn<(input: unknown) => Promise<unknown>>(),
  moveToPersonal: vi.fn<(input: unknown) => Promise<unknown>>(),
  restore: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: {
      list: () => host.list(),
      turn: (input: unknown) => host.turn(input),
      pin: (input: unknown) => host.pin(input),
      unpin: (input: unknown) => host.unpin(input),
      moveToOrganisation: (input: unknown) => host.moveToOrganisation(input),
      moveToPersonal: (input: unknown) => host.moveToPersonal(input),
      restore: (input: unknown) => host.restore(input),
      archived: () => new Promise(() => undefined),
      restoreRun: () => new Promise(() => undefined),
    },
    archive: {},
    automation: { archived: {}, archivedRuns: {} },
    script: { get: () => new Promise(() => undefined) },
    comment: { countOpen: () => new Promise(() => undefined) },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const FIRST_ID = "0190a4c0-0000-7000-8000-000000000001";
const SECOND_ID = "0190a4c0-0000-7000-8000-000000000002";
const THIRD_ID = "0190a4c0-0000-7000-8000-000000000003";

let queryClient: QueryClient;

function task(id: string, pinned: boolean): Task {
  return {
    id,
    title: id,
    orgId: null,
    pinned,
    pickedUp: null,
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
  tasks: [task(FIRST_ID, true), task(SECOND_ID, false), task(THIRD_ID, false)],
  flowConversations: [],
  toolConversations: [],
  automationRuns: [],
};

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function shown(): { id: string; pinned: boolean }[] {
  return (
    queryClient
      .getQueryData<TaskList>(taskListQuery().queryKey)
      ?.tasks.map(({ id, pinned }) => ({ id, pinned })) ?? []
  );
}

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, LIST);
});

describe("usePinTask", () => {
  it("pins a task at once, where it stands in the list, before the host answers", async () => {
    const answer = Promise.withResolvers<null>();
    host.pin.mockReturnValue(answer.promise);
    const { result } = renderHook(() => usePinTask(), { wrapper });

    act(() => {
      result.current.mutate({ taskId: SECOND_ID, pinned: true });
    });

    await vi.waitFor(() => {
      expect(shown()).toEqual([
        { id: FIRST_ID, pinned: true },
        { id: SECOND_ID, pinned: true },
        { id: THIRD_ID, pinned: false },
      ]);
    });
    expect(host.pin).toHaveBeenCalledWith({ taskId: SECOND_ID });
    expect(host.unpin).not.toHaveBeenCalled();
    await act(async () => {
      answer.resolve(null);
      await answer.promise;
    });
  });

  it("unpins a task by the host's unpin", async () => {
    host.unpin.mockResolvedValue(null);
    const { result } = renderHook(() => usePinTask(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ taskId: FIRST_ID, pinned: false });
    });

    expect(host.unpin).toHaveBeenCalledWith({ taskId: FIRST_ID });
    expect(host.pin).not.toHaveBeenCalled();
  });

  it("puts the task back in its section when the host refuses", async () => {
    host.pin.mockRejectedValue(new Error("refused"));
    const { result } = renderHook(() => usePinTask(), { wrapper });

    await act(async () => {
      await result.current
        .mutateAsync({ taskId: SECOND_ID, pinned: true })
        .catch(() => undefined);
    });

    expect(shown()).toEqual([
      { id: FIRST_ID, pinned: true },
      { id: SECOND_ID, pinned: false },
      { id: THIRD_ID, pinned: false },
    ]);
  });

  it("sends two quick changes of the same task in the order they were made", async () => {
    const first = Promise.withResolvers<null>();
    const calls: string[] = [];
    host.pin.mockImplementation(() => {
      calls.push("pin");
      return first.promise;
    });
    host.unpin.mockImplementation(() => {
      calls.push("unpin");
      return Promise.resolve(null);
    });
    const { result } = renderHook(() => usePinTask(), { wrapper });

    act(() => {
      result.current.mutate({ taskId: SECOND_ID, pinned: true });
      result.current.mutate({ taskId: SECOND_ID, pinned: false });
    });

    await vi.waitFor(() => {
      expect(calls).toEqual(["pin"]);
    });
    expect(shown()[1]).toEqual({ id: SECOND_ID, pinned: false });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls).toEqual(["pin"]);
    await act(async () => {
      first.resolve(null);
      await first.promise;
    });
    await vi.waitFor(() => {
      expect(calls).toEqual(["pin", "unpin"]);
    });
  });
});

function spaces(): { id: string; orgId: string | null }[] {
  return (
    queryClient
      .getQueryData<TaskList>(taskListQuery().queryKey)
      ?.tasks.map(({ id, orgId }) => ({ id, orgId })) ?? []
  );
}

describe("useMoveTaskToOrganisation", () => {
  const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

  it("moves the task into the organisation at once, before the host answers", async () => {
    host.moveToOrganisation.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useMoveTaskToOrganisation(), {
      wrapper,
    });

    act(() => {
      result.current.mutate({ taskId: SECOND_ID, orgId: NORTHWIND });
    });

    await vi.waitFor(() => {
      expect(spaces()).toEqual([
        { id: FIRST_ID, orgId: null },
        { id: SECOND_ID, orgId: NORTHWIND },
        { id: THIRD_ID, orgId: null },
      ]);
    });
    expect(host.moveToOrganisation).toHaveBeenCalledWith({
      taskId: SECOND_ID,
      orgId: NORTHWIND,
    });
  });

  it("gives the task back to Personal when the host refuses", async () => {
    host.moveToOrganisation.mockRejectedValue(new Error("not connected"));
    const { result } = renderHook(() => useMoveTaskToOrganisation(), {
      wrapper,
    });

    act(() => {
      result.current.mutate({ taskId: SECOND_ID, orgId: NORTHWIND });
    });

    await vi.waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(spaces().every(({ orgId }) => orgId === null)).toBe(true);
  });
});

describe("useMoveTaskToPersonal", () => {
  const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

  function seedInNorthwind(): void {
    queryClient.setQueryData<TaskList>(taskListQuery().queryKey, (list) =>
      list === undefined
        ? list
        : withOrganisation(list, { taskId: SECOND_ID, orgId: NORTHWIND }),
    );
  }

  it("moves the task to Personal at once, before the host answers", async () => {
    seedInNorthwind();
    host.moveToPersonal.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useMoveTaskToPersonal(), { wrapper });

    act(() => {
      result.current.mutate({ taskId: SECOND_ID, from: NORTHWIND });
    });

    await vi.waitFor(() => {
      expect(host.moveToPersonal).toHaveBeenCalledWith({ taskId: SECOND_ID });
    });
    expect(spaces().every(({ orgId }) => orgId === null)).toBe(true);
  });

  it("reads the comments again once moved, since the teammates' ones left the task", async () => {
    seedInNorthwind();
    const { queryKey } = openCommentCountsQuery(SECOND_ID);
    queryClient.setQueryData(queryKey, {
      counts: [{ path: "plan.md", open: 1 }],
    });
    host.moveToPersonal.mockResolvedValue(null);
    const { result } = renderHook(() => useMoveTaskToPersonal(), { wrapper });

    act(() => {
      result.current.mutate({ taskId: SECOND_ID, from: NORTHWIND });
    });

    await vi.waitFor(() => {
      expect(queryClient.getQueryState(queryKey)?.isInvalidated).toBe(true);
    });
  });

  it("puts the task back in its organisation when the host refuses", async () => {
    seedInNorthwind();
    host.moveToPersonal.mockRejectedValue(new Error("folder missing"));
    const { result } = renderHook(() => useMoveTaskToPersonal(), { wrapper });

    act(() => {
      result.current.mutate({ taskId: SECOND_ID, from: NORTHWIND });
    });

    await vi.waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(spaces()).toEqual([
      { id: FIRST_ID, orgId: null },
      { id: SECOND_ID, orgId: NORTHWIND },
      { id: THIRD_ID, orgId: null },
    ]);
  });
});

describe("useRestoreConversationTask", () => {
  it("reads the lists again rather than putting the conversation among the tasks", async () => {
    const back = task(THIRD_ID, false);
    const list: TaskList = {
      tasks: [task(FIRST_ID, true)],
      toolConversations: [],
      automationRuns: [],
      flowConversations: [
        {
          task: back,
          flowId: "personal::ship",
          flowName: "ship",
          request: "Add a judge",
          level: "personal",
          path: "~/.verdikt/flows/ship.yaml",
          sessionId: SECOND_ID,
          purpose: "change",
          written: true,
          startedAt: "2026-07-14T09:00:00.000Z",
        },
      ],
    };
    host.restore.mockResolvedValue({ task: back, sessionId: null });
    host.list.mockResolvedValue(list);
    const { result } = renderHook(() => useRestoreConversationTask(), {
      wrapper,
    });

    await act(async () => {
      await result.current.mutateAsync({ taskId: THIRD_ID });
    });

    expect(queryClient.getQueryData(taskListQuery().queryKey)).toEqual(list);
  });
});

describe("two tasks", () => {
  it("pins a task while the pin of another waits for its answer", async () => {
    host.pin.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => usePinTask(), { wrapper });

    act(() => {
      result.current.mutate({ taskId: SECOND_ID, pinned: true });
      result.current.mutate({ taskId: THIRD_ID, pinned: true });
    });

    await vi.waitFor(() => {
      expect(host.pin.mock.calls).toEqual([
        [{ taskId: SECOND_ID }],
        [{ taskId: THIRD_ID }],
      ]);
    });
  });

  it("turns a task on while another is slow to turn off, and keeps the turns of one task in order", async () => {
    const stopped = Promise.withResolvers<null>();
    host.turn.mockReturnValueOnce(stopped.promise).mockResolvedValue(null);
    const { result } = renderHook(() => useTurnTask(), { wrapper });

    act(() => {
      result.current.mutate({ taskId: FIRST_ID, state: "off" });
      result.current.mutate({ taskId: FIRST_ID, state: "on" });
      result.current.mutate({ taskId: SECOND_ID, state: "off" });
    });
    await vi.waitFor(() => {
      expect(host.turn.mock.calls).toEqual([
        [{ taskId: FIRST_ID, state: "off" }],
        [{ taskId: SECOND_ID, state: "off" }],
      ]);
    });
    act(() => {
      stopped.resolve(null);
    });

    await vi.waitFor(() => {
      expect(host.turn).toHaveBeenLastCalledWith({
        taskId: FIRST_ID,
        state: "on",
      });
    });
  });
});
