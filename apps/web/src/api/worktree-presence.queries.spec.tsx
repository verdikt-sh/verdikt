import type { Task, WorktreePresence } from "@repo/sdk";
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  useMissingWorktree,
  useMissingWorktrees,
  useWorktreePresence,
} from "~/api/worktree-presence.queries";
import { worktreePresenceQuery } from "~/lib/host-queries";
import { Route as TaskRoute } from "~/routes/_app/tasks/$taskId/index";
import { Route as SessionRoute } from "~/routes/_app/tasks/$taskId/sessions/$sessionId";
import { Route as WorkRoute } from "~/routes/_app/tasks/$taskId/work";

const host = vi.hoisted(() => ({
  worktreePresence: vi.fn<(input: { taskId: string }) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    cost: { ofTask: () => new Promise(() => undefined) },
    checkpoint: { putBack: () => new Promise(() => undefined) },
    document: { list: () => new Promise(() => undefined) },
    variant: { leftConflict: () => new Promise(() => undefined) },
    task: {
      worktreePresence: (input: { taskId: string }) =>
        host.worktreePresence(input),
    },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

const A_FEW_SECONDS_MS = 5000;

const OTHER_TASK_ID = "0190a4c0-0000-7000-8000-000000000002";

const PRESENT: WorktreePresence = {
  kind: "present",
  shown: null,
  branch: null,
};

const MISSING: WorktreePresence = {
  kind: "missing",
  shown: "~/Verdikt/worktrees/platform/fix-the-login",
  branch: { name: "verdikt/fix-the-login", state: "kept", base: "main" },
};

const READY: Task["worktree"] = {
  kind: "worktree",
  status: "ready",
  path: "/worktrees/platform/fix-the-login",
  failure: null,
};

beforeEach(() => {
  host.worktreePresence.mockReset();
  host.worktreePresence.mockResolvedValue(MISSING);
});

afterEach(() => {
  vi.useRealTimers();
  focusManager.setFocused(undefined);
});

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

it("asks the host nothing while the worktree is not ready", async () => {
  const { result } = renderHook(() => useWorktreePresence(TASK_ID, false), {
    wrapper,
  });

  await act(() => Promise.resolve());

  expect(host.worktreePresence).not.toHaveBeenCalled();
  expect(result.current.data).toBeUndefined();
});

it("reads whether the worktree of a ready task is still there", async () => {
  const { result } = renderHook(() => useWorktreePresence(TASK_ID, true), {
    wrapper,
  });

  await vi.waitFor(() => {
    expect(result.current.data).toEqual(MISSING);
  });
  expect(host.worktreePresence).toHaveBeenCalledWith({ taskId: TASK_ID });
});

it("reads it again when the window comes back to the front", async () => {
  const { result } = renderHook(() => useWorktreePresence(TASK_ID, true), {
    wrapper,
  });
  await vi.waitFor(() => {
    expect(result.current.data).toEqual(MISSING);
  });

  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });

  await vi.waitFor(() => {
    expect(host.worktreePresence).toHaveBeenCalledTimes(2);
  });
});

it("reads it again every few seconds, so it follows the folder leaving the disk and coming back", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  host.worktreePresence.mockResolvedValue(PRESENT);
  const { result } = renderHook(() => useWorktreePresence(TASK_ID, true), {
    wrapper,
  });
  await vi.waitFor(() => {
    expect(result.current.data).toEqual(PRESENT);
  });

  host.worktreePresence.mockResolvedValue(MISSING);
  await act(() => vi.advanceTimersByTimeAsync(A_FEW_SECONDS_MS));

  expect(result.current.data).toEqual(MISSING);

  host.worktreePresence.mockResolvedValue(PRESENT);
  await act(() => vi.advanceTimersByTimeAsync(A_FEW_SECONDS_MS));

  expect(result.current.data).toEqual(PRESENT);
});

function cachePresence(
  queryClient: QueryClient,
  { taskId, presence }: { taskId: string; presence: WorktreePresence },
): void {
  queryClient.getQueryCache().build(queryClient, worktreePresenceQuery(taskId));
  queryClient.setQueryData(worktreePresenceQuery(taskId).queryKey, presence);
}

function renderMissingWorktrees(queryClient: QueryClient) {
  return renderHook(() => useMissingWorktrees(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

it("knows the tasks whose worktree the cache last read as missing, without asking the host", async () => {
  const queryClient = new QueryClient();
  cachePresence(queryClient, { taskId: TASK_ID, presence: MISSING });
  cachePresence(queryClient, { taskId: OTHER_TASK_ID, presence: PRESENT });
  const { result } = renderMissingWorktrees(queryClient);

  expect([...result.current]).toEqual([TASK_ID]);

  act(() => {
    queryClient.setQueryData(worktreePresenceQuery(TASK_ID).queryKey, PRESENT);
    queryClient.setQueryData(
      worktreePresenceQuery(OTHER_TASK_ID).queryKey,
      MISSING,
    );
  });

  expect([...result.current]).toEqual([OTHER_TASK_ID]);

  act(() => {
    queryClient.setQueryData(
      worktreePresenceQuery(OTHER_TASK_ID).queryKey,
      PRESENT,
    );
  });

  expect([...result.current]).toEqual([]);
  await act(() => Promise.resolve());
  expect(host.worktreePresence).not.toHaveBeenCalled();
});

it("hands back the same set while what is missing does not change", () => {
  const queryClient = new QueryClient();
  cachePresence(queryClient, { taskId: TASK_ID, presence: MISSING });
  const { result, rerender } = renderMissingWorktrees(queryClient);
  const first = result.current;

  rerender();

  expect(result.current).toBe(first);

  act(() => {
    cachePresence(queryClient, { taskId: OTHER_TASK_ID, presence: PRESENT });
  });

  expect(result.current).toBe(first);
});

it("does not read the cache again for a change that is not about a presence read", () => {
  const queryClient = new QueryClient();
  cachePresence(queryClient, { taskId: TASK_ID, presence: MISSING });
  renderMissingWorktrees(queryClient);
  const readAll = vi.spyOn(queryClient.getQueryCache(), "getAll");

  act(() => {
    queryClient.setQueryData(["unrelated"], 1);
  });

  expect(readAll).not.toHaveBeenCalled();

  act(() => {
    cachePresence(queryClient, { taskId: OTHER_TASK_ID, presence: MISSING });
  });

  expect(readAll).toHaveBeenCalled();
});

it("counts no task for a missing read cached without its presence marker", () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(worktreePresenceQuery(TASK_ID).queryKey, MISSING);
  const { result } = renderMissingWorktrees(queryClient);

  expect([...result.current]).toEqual([]);
});

type Loader = (args: {
  context: { queryClient: QueryClient };
  params: { taskId: string };
}) => unknown;

it.each([
  ["the task", TaskRoute],
  ["its work", WorkRoute],
  ["a session of it", SessionRoute],
])(
  "starts reading whether the worktree is there on the way to %s, without waiting for the answer",
  async (_screen, route) => {
    host.worktreePresence.mockReturnValue(new Promise(() => undefined));
    const queryClient = new QueryClient();
    const loader = route.options.loader as unknown as Loader;

    const loaded = loader({
      context: { queryClient },
      params: { taskId: TASK_ID },
    });

    expect(loaded).toBeUndefined();
    await vi.waitFor(() => {
      expect(host.worktreePresence).toHaveBeenCalledWith({ taskId: TASK_ID });
    });
    expect(
      queryClient.getQueryState(worktreePresenceQuery(TASK_ID).queryKey)
        ?.fetchStatus,
    ).toBe("fetching");
  },
);

it.each([
  { read: "just now", agoMs: 500, reads: 1 },
  { read: "a few seconds ago", agoMs: A_FEW_SECONDS_MS, reads: 2 },
])(
  "a menu that opens on a worktree read $read reads it $reads times in all",
  async ({ agoMs, reads }) => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    await queryClient.query(worktreePresenceQuery(TASK_ID));
    vi.setSystemTime(Date.now() + agoMs);

    const { result } = renderHook(
      () => useMissingWorktree({ id: TASK_ID, worktree: READY }),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>
            {children}
          </QueryClientProvider>
        ),
      },
    );
    await act(() => Promise.resolve());

    expect(result.current).toEqual(MISSING);
    expect(host.worktreePresence).toHaveBeenCalledTimes(reads);
  },
);
