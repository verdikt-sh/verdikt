import type { RestoreRun, RestoreRunSnapshot } from "@repo/sdk";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useRestoreRun } from "~/features/task-work/api/restore.queries";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  restoreRun: vi.fn<(input: unknown) => Promise<unknown>>(),
  watchRestore: vi.fn<(input: unknown) => Promise<AsyncIterable<unknown>>>(),
  list: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: {
      list: () => host.list(),
      restoreRun: (input: unknown) => host.restoreRun(input),
      watchRestore: (input: unknown) => host.watchRestore(input),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

let queryClient: QueryClient;

function runAt(step: RestoreRun["step"], over: Partial<RestoreRun> = {}) {
  return {
    kind: "task",
    step,
    failure: null,
    sessionId: null,
    worktree: {
      path: "/repos/platform/fix-the-login",
      shown: "/repos/platform/fix-the-login",
      branch: "fix",
      base: null,
    },
    documents: { count: null, folder: "docs" },
    port: 4310,
    ...over,
  } satisfies RestoreRun;
}

async function* closing(...sent: RestoreRunSnapshot[]) {
  for (const snapshot of sent) {
    yield await Promise.resolve(snapshot);
  }
}

async function* snapshots(...sent: RestoreRunSnapshot[]) {
  yield* closing(...sent);
  await new Promise(() => undefined);
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  host.restoreRun.mockReset();
  host.watchRestore.mockReset();
  host.list.mockReset().mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

it("reads the restore once, then follows it from where the snapshot ends", async () => {
  host.restoreRun.mockResolvedValue({ run: runAt("worktree"), next: 2 });
  host.watchRestore.mockResolvedValue(
    snapshots(
      { run: runAt("documents"), next: 3 },
      { run: runAt("launch"), next: 4 },
    ),
  );

  const { result } = renderHook(() => useRestoreRun(TASK_ID), { wrapper });

  await vi.waitFor(() => {
    expect(result.current.data?.run?.step).toBe("launch");
  });
  expect(host.restoreRun).toHaveBeenCalledTimes(1);
  expect(host.watchRestore).toHaveBeenCalledWith({ taskId: TASK_ID, after: 2 });
});

it("reads the task list again when the restore moves to another step", async () => {
  host.restoreRun.mockResolvedValue({ run: runAt("documents"), next: 1 });
  host.watchRestore.mockResolvedValue(
    snapshots({ run: runAt("launch"), next: 2 }),
  );

  renderHook(
    () => {
      useQuery(taskListQuery());
      return useRestoreRun(TASK_ID);
    },
    { wrapper },
  );

  await vi.waitFor(() => {
    expect(host.list).toHaveBeenCalledTimes(2);
  });
});

it("reads the task list again before it says the restore is over", async () => {
  let lists = 0;
  host.list.mockImplementation(async () => {
    await Promise.resolve();
    lists += 1;
    return { tasks: [], flowConversations: [], toolConversations: [] };
  });
  host.restoreRun.mockResolvedValue({ run: runAt("resume"), next: 5 });
  host.watchRestore.mockResolvedValue(snapshots({ run: null, next: 6 }));
  const seen: boolean[] = [];

  const { result } = renderHook(
    () => {
      useQuery(taskListQuery());
      const query = useRestoreRun(TASK_ID);
      if (query.data?.run === null) {
        seen.push(lists === 2);
      }
      return query;
    },
    { wrapper },
  );

  await vi.waitFor(() => {
    expect(result.current.data?.run).toBeNull();
  });
  expect(seen[0]).toBe(true);
});

it("reads the restore again, and follows it from there, when its stream breaks", async () => {
  host.restoreRun
    .mockResolvedValueOnce({ run: runAt("worktree"), next: 1 })
    .mockResolvedValueOnce({ run: runAt("documents"), next: 3 });
  host.watchRestore
    .mockRejectedValueOnce(new Error("lost"))
    .mockResolvedValueOnce(snapshots({ run: runAt("launch"), next: 4 }));

  const { result } = renderHook(() => useRestoreRun(TASK_ID), { wrapper });

  await vi.waitFor(() => {
    expect(result.current.data?.run?.step).toBe("launch");
  });
  expect(host.restoreRun).toHaveBeenCalledTimes(2);
  expect(host.watchRestore).toHaveBeenLastCalledWith({
    taskId: TASK_ID,
    after: 3,
  });
});

it("reads the restore again, and follows it from there, when its stream ends while the restore runs, even within the same millisecond", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  host.restoreRun
    .mockResolvedValueOnce({ run: runAt("worktree"), next: 1 })
    .mockResolvedValueOnce({ run: runAt("launch"), next: 4 });
  host.watchRestore
    .mockResolvedValueOnce(closing({ run: runAt("documents"), next: 2 }))
    .mockResolvedValueOnce(snapshots());

  const { result } = renderHook(() => useRestoreRun(TASK_ID), { wrapper });

  await vi.waitFor(() => {
    expect(host.watchRestore).toHaveBeenLastCalledWith({
      taskId: TASK_ID,
      after: 4,
    });
  });
  expect(result.current.data?.run?.step).toBe("launch");
  expect(host.restoreRun).toHaveBeenCalledTimes(2);
});

it.each([
  ["no restore", { run: null, next: 0 }],
  [
    "a failed restore",
    {
      run: runAt("worktree", {
        failure: { cause: "path-occupied", detail: null },
      }),
      next: 2,
    },
  ],
])("follows nothing for %s", async (_name, snapshot) => {
  host.restoreRun.mockResolvedValue(snapshot);

  const { result } = renderHook(() => useRestoreRun(TASK_ID), { wrapper });

  await vi.waitFor(() => {
    expect(result.current.isSuccess).toBe(true);
  });
  expect(host.watchRestore).not.toHaveBeenCalled();
});
