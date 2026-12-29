import type { WorktreePresence } from "@repo/sdk";
import { TASK_RUNS_AT_MOST } from "@repo/sdk/task-title";
import {
  focusManager,
  QueryClient,
  QueryObserver,
} from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  invalidateServerState,
  loadSettings,
  missingWorktreeTaskIds,
  openInQuery,
  serverQuery,
  taskRunsQuery,
  worktreePresenceQuery,
} from "~/lib/host-queries";
import { Route as OpenInSettings } from "~/routes/settings/open-in";

const CONNECTED = {
  connection: {
    organisation: { name: "Northwind" },
    server: {
      origin: "https://verdikt.northwind.dev",
      host: "verdikt.northwind.dev",
    },
    account: { email: "alex@northwind.dev", role: "admin", name: null },
    incompatibility: null,
  },
};

type TaskRunsInput = { taskIds: string[] };

const host = vi.hoisted(() => ({
  server: vi.fn<() => Promise<unknown>>(),
  openInList: vi.fn<(signal: AbortSignal | null) => Promise<unknown>>(),
  worktreePresence: vi.fn<() => Promise<unknown>>(),
  taskRuns: vi.fn<(input: TaskRunsInput) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: { get: () => host.server() },
    system: { info: () => Promise.resolve({ version: "0.1.0" }) },
    preference: { get: () => Promise.resolve({ theme: "system" }) },
    openIn: {
      list: (_input: unknown, options?: { signal?: AbortSignal }) =>
        host.openInList(options?.signal ?? null),
    },
    flow: { taskRuns: (input: TaskRunsInput) => host.taskRuns(input) },
    task: { worktreePresence: () => host.worktreePresence() },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

beforeEach(() => {
  host.server.mockReset();
  host.openInList.mockReset();
  host.openInList.mockResolvedValue({ items: [] });
  host.worktreePresence.mockReset();
  host.taskRuns.mockReset();
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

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

function cachePresence(
  queryClient: QueryClient,
  { taskId, presence }: { taskId: string; presence: WorktreePresence },
): void {
  queryClient.getQueryCache().build(queryClient, worktreePresenceQuery(taskId));
  queryClient.setQueryData(worktreePresenceQuery(taskId).queryKey, presence);
}

it("asks the host for the server the first time Settings opens", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  host.server.mockResolvedValueOnce(CONNECTED);

  await expect(loadSettings(queryClient)).resolves.toEqual([
    { version: "0.1.0" },
    CONNECTED,
    { theme: "system" },
  ]);
  expect(host.server).toHaveBeenCalledOnce();
});

it("opens Settings while Check again asks the server twice over", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  host.server.mockResolvedValueOnce(CONNECTED);
  const shown = new QueryObserver(queryClient, serverQuery());
  const unsubscribe = shown.subscribe(() => undefined);
  await vi.waitFor(() => {
    expect(shown.getCurrentResult().data).toEqual(CONNECTED);
  });
  const checked = Promise.withResolvers<unknown>();
  const checkedAgain = Promise.withResolvers<unknown>();
  host.server
    .mockReturnValueOnce(checked.promise)
    .mockReturnValueOnce(checkedAgain.promise);

  const checking = invalidateServerState(queryClient);
  const opening = loadSettings(queryClient);
  const checkingAgain = invalidateServerState(queryClient);
  checked.resolve(CONNECTED);
  checkedAgain.resolve(CONNECTED);

  await expect(opening).resolves.toEqual([
    { version: "0.1.0" },
    CONNECTED,
    { theme: "system" },
  ]);
  await Promise.all([checking, checkingAgain]);
  unsubscribe();
});

it("lets the host finish the Open in list when the screen that asked for it is left, and gives it to the next screen", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const LISTED = { items: [] };
  const detection = Promise.withResolvers<unknown>();
  host.openInList.mockReturnValueOnce(detection.promise);
  const left = new QueryObserver(queryClient, openInQuery());
  const leave = left.subscribe(() => undefined);
  await vi.waitFor(() => {
    expect(host.openInList).toHaveBeenCalledOnce();
  });

  leave();
  const shown = new QueryObserver(queryClient, openInQuery());
  const unsubscribe = shown.subscribe(() => undefined);
  detection.resolve(LISTED);

  await vi.waitFor(() => {
    expect(shown.getCurrentResult().data).toBe(LISTED);
  });
  expect(host.openInList).toHaveBeenCalledOnce();
  expect(host.openInList.mock.calls[0]?.[0]?.aborted ?? false).toBe(false);
  unsubscribe();
});

describe("the Open in list", () => {
  const DETECTED = { items: [], detected: true };
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.useFakeTimers();
    host.openInList.mockResolvedValue(DETECTED);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.mount();
  });

  afterEach(() => {
    queryClient.unmount();
    focusManager.setFocused(undefined);
    vi.useRealTimers();
  });

  async function openTask(): Promise<() => void> {
    const shown = new QueryObserver(queryClient, openInQuery());
    const leave = shown.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(10);
    return leave;
  }

  it("is not read again by each task opened in the next five minutes, then is", async () => {
    for (let opened = 0; opened < 5; opened += 1) {
      (await openTask())();
    }
    expect(host.openInList).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(4 * 60_000);
    (await openTask())();
    expect(host.openInList).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(60_000);
    (await openTask())();
    expect(host.openInList).toHaveBeenCalledTimes(2);
  });

  it("is read again as soon as the user comes back to the window, as after installing an app", async () => {
    const leave = await openTask();
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await vi.advanceTimersByTimeAsync(10);

    expect(host.openInList).toHaveBeenCalledTimes(2);
    leave();
  });

  it("is read again each time Settings, Open in opens", async () => {
    (await openTask())();
    const loader = OpenInSettings.options.loader;
    if (typeof loader !== "function") throw new Error("no loader");

    await loader({ context: { queryClient } } as never);

    expect(host.openInList).toHaveBeenCalledTimes(2);
  });

  it("is read again by the next task when the apps could not be detected", async () => {
    host.openInList.mockResolvedValueOnce({ items: [], detected: false });
    (await openTask())();

    (await openTask())();

    expect(host.openInList).toHaveBeenCalledTimes(2);
  });
});

it("names the tasks whose worktree the cache last read as missing, and drops one read again as present", () => {
  const queryClient = new QueryClient();
  cachePresence(queryClient, { taskId: TASK_ID, presence: MISSING });
  cachePresence(queryClient, { taskId: OTHER_TASK_ID, presence: PRESENT });

  expect(missingWorktreeTaskIds(queryClient)).toEqual([TASK_ID]);

  queryClient.setQueryData(worktreePresenceQuery(TASK_ID).queryKey, PRESENT);

  expect(missingWorktreeTaskIds(queryClient)).toEqual([]);
  expect(host.worktreePresence).not.toHaveBeenCalled();
});

it("counts no task for a cache entry that is not a presence read", () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(worktreePresenceQuery(TASK_ID).queryKey, MISSING);
  queryClient.setQueryData(["unrelated"], MISSING);

  expect(missingWorktreeTaskIds(queryClient)).toEqual([]);
});

it("reads the runs of more tasks than one call takes, in calls the host accepts", async () => {
  host.taskRuns.mockImplementation(({ taskIds }) =>
    taskIds.length > TASK_RUNS_AT_MOST
      ? Promise.reject(new Error("Input validation failed"))
      : Promise.resolve({ runs: taskIds.map((taskId) => ({ taskId })) }),
  );
  const taskIds = Array.from(
    { length: 2 * TASK_RUNS_AT_MOST + 1 },
    (_, index) => `0190a4c0-0000-7000-8000-${String(index).padStart(12, "0")}`,
  );

  const { runs } = await new QueryClient().query(taskRunsQuery(taskIds));

  expect(runs.map(({ taskId }) => taskId)).toEqual(taskIds);
  expect(host.taskRuns).toHaveBeenCalledTimes(3);
});
