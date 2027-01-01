import type { SyncStatus, SyncStatusSnapshot } from "@repo/sdk";
import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";

import type * as Feed from "~/api/sync.queries";
import {
  commentAuthorQuery,
  commentThreadsQuery,
  membersQuery,
  openCommentCountsQuery,
  serverQuery,
  syncStatusQuery,
  taskListQuery,
  unreadCommentsQuery,
} from "~/lib/host-queries";

let feed: typeof Feed;
let logged: MockInstance<typeof console.error>;

const host = vi.hoisted(() => ({
  status: "connected",
  snapshot: {
    orgId: null,
    status: { state: "solo" },
    unsent: { count: 0, waiting: 0, version: 0, trouble: false },
    unsentElsewhere: [],
    live: true,
    restored: null,
    pulled: 0,
    next: 0,
  } as unknown,
  server: vi.fn<() => Promise<unknown>>(),
  members: vi.fn<() => Promise<unknown>>(),
  watchStatus:
    vi.fn<
      (
        input: { after: number },
        options: { signal?: AbortSignal },
      ) => Promise<unknown>
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: {
      list: () => Promise.resolve([]),
      archived: () => Promise.resolve([]),
    },
    comment: {
      listThreads: () => Promise.resolve([]),
      countOpen: () => Promise.resolve(0),
      author: () => Promise.resolve(null),
      listUnread: () => Promise.resolve({ threads: [] }),
    },
    server: {
      get: () => host.server(),
      listMembers: () => host.members(),
    },
    sync: {
      status: () => Promise.resolve(host.snapshot),
      watchStatus: (
        input: { after: number },
        options: { signal?: AbortSignal },
      ) => host.watchStatus(input, options),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => host.status,
    onHostConnectionChange: () => () => undefined,
  };
});

const UPLOADING: SyncStatus = {
  state: "uploading",
  again: false,
  tasks: { sent: 25, total: 65 },
  documents: { sent: 90, total: 236 },
  percent: 38,
};

let queryClient: QueryClient;

function snapshot(status: SyncStatus, next: number): SyncStatusSnapshot {
  return {
    orgId: null,
    status,
    unsent: { count: 0, waiting: 0, version: 0, trouble: false },
    unsentElsewhere: [],
    live: true,
    restored: null,
    pulled: 0,
    next,
  };
}

async function* hanging(
  signal: AbortSignal | undefined,
  ...sent: SyncStatusSnapshot[]
) {
  for (const change of sent) {
    yield await Promise.resolve(change);
  }
  await new Promise((resolve) => {
    signal?.addEventListener("abort", resolve);
  });
}

function streams(...sent: SyncStatusSnapshot[]): void {
  host.watchStatus.mockImplementation((_input, options) =>
    Promise.resolve(hanging(options.signal, ...sent)),
  );
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function follow(onUploaded: (uploaded: Feed.SyncUploaded) => void = vi.fn()) {
  return renderHook(
    () => {
      feed.useSyncStatusFeed({ onUploaded, onRestored: vi.fn() });
      return feed.useSyncStatus((status) => status.state).data ?? null;
    },
    { wrapper },
  );
}

beforeEach(async () => {
  vi.resetModules();
  feed = await import("~/api/sync.queries");
  queryClient = new QueryClient();
  host.status = "connected";
  host.snapshot = snapshot({ state: "solo" }, 0);
  host.server.mockReset().mockResolvedValue({ connections: [], shown: null });
  host.members.mockReset().mockResolvedValue("no member");
  host.watchStatus.mockReset();
  logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("writes each status the host streams into the cache the readers select from", async () => {
  streams(snapshot({ state: "synced" }, 4), snapshot(UPLOADING, 5));

  const { result } = follow();

  await vi.waitFor(() => {
    expect(result.current).toBe("uploading");
  });
  expect(queryClient.getQueryData(syncStatusQuery().queryKey)).toEqual(
    snapshot(UPLOADING, 5),
  );
  expect(host.watchStatus).toHaveBeenCalledWith(
    { after: 0 },
    { signal: expect.any(AbortSignal) },
  );
});

it("opens the stream after the status the page already holds", async () => {
  queryClient.setQueryData(
    syncStatusQuery().queryKey,
    snapshot({ state: "synced" }, 7),
  );
  streams();

  follow();

  await vi.waitFor(() => {
    expect(host.watchStatus).toHaveBeenCalledWith(
      { after: 7 },
      { signal: expect.any(AbortSignal) },
    );
  });
});

it("reads the server again when the host says offline, and when it is back", async () => {
  const { promise: cut, resolve: goOffline } = Promise.withResolvers<null>();
  const { promise: back, resolve: comeBack } = Promise.withResolvers<null>();
  const offline = { state: "offline", lastSyncedAt: null } as const;
  async function* statuses(signal: AbortSignal | undefined) {
    yield snapshot({ state: "synced" }, 1);
    await cut;
    yield snapshot({ ...offline, waiting: 1 }, 2);
    yield snapshot({ ...offline, waiting: 2 }, 3);
    await back;
    yield* hanging(
      signal,
      snapshot({ state: "syncing" }, 4),
      snapshot({ state: "synced" }, 5),
    );
  }
  host.watchStatus.mockImplementation((_input, { signal }) =>
    Promise.resolve(statuses(signal)),
  );
  const shown = () =>
    queryClient.getQueryData<SyncStatusSnapshot>(syncStatusQuery().queryKey)
      ?.next;
  const server = new QueryObserver(queryClient, {
    ...serverQuery(),
    staleTime: Infinity,
  });
  const stop = server.subscribe(() => undefined);

  follow();
  await vi.waitFor(() => {
    expect(shown()).toBe(1);
    expect(server.getCurrentResult().isSuccess).toBe(true);
  });
  expect(host.server).toHaveBeenCalledOnce();

  goOffline(null);
  await vi.waitFor(() => {
    expect(shown()).toBe(3);
  });
  expect(host.server).toHaveBeenCalledTimes(2);

  comeBack(null);
  await vi.waitFor(() => {
    expect(shown()).toBe(5);
  });
  expect(host.server).toHaveBeenCalledTimes(3);
  stop();
});

it("tells once that the upload is over, with the totals of the last progress it saw", async () => {
  const onUploaded = vi.fn();
  streams(
    snapshot(UPLOADING, 1),
    snapshot({ ...UPLOADING, percent: 90 }, 2),
    snapshot({ state: "synced" }, 3),
    snapshot({ state: "offline", waiting: 0, lastSyncedAt: null }, 4),
    snapshot({ state: "synced" }, 5),
  );

  const { result } = follow(onUploaded);

  await vi.waitFor(() => {
    expect(queryClient.getQueryData(syncStatusQuery().queryKey)).toEqual(
      snapshot({ state: "synced" }, 5),
    );
  });
  expect(result.current).toBe("synced");
  expect(onUploaded).toHaveBeenCalledExactlyOnceWith({
    tasks: 65,
    documents: 236,
  });
});

it("tells that the upload is over only once the host says synced, not while it still syncs", async () => {
  const onUploaded = vi.fn();
  streams(snapshot(UPLOADING, 1), snapshot({ state: "syncing" }, 2));

  const { result } = follow(onUploaded);

  await vi.waitFor(() => {
    expect(result.current).toBe("syncing");
  });
  expect(onUploaded).not.toHaveBeenCalled();
});

it("tells that an upload is over once the host says synced after syncing", async () => {
  const onUploaded = vi.fn();
  streams(
    snapshot(UPLOADING, 1),
    snapshot({ state: "syncing" }, 2),
    snapshot({ state: "synced" }, 3),
  );

  follow(onUploaded);

  await vi.waitFor(() => {
    expect(onUploaded).toHaveBeenCalledExactlyOnceWith({
      tasks: 65,
      documents: 236,
    });
  });
});

it("tells that an upload the page already held is over", async () => {
  const onUploaded = vi.fn();
  queryClient.setQueryData(syncStatusQuery().queryKey, snapshot(UPLOADING, 6));
  streams(snapshot({ state: "synced" }, 7));

  follow(onUploaded);

  await vi.waitFor(() => {
    expect(onUploaded).toHaveBeenCalledExactlyOnceWith({
      tasks: 65,
      documents: 236,
    });
  });
});

it("tells nothing for an app already synced, nor for an upload a disconnect cut short", async () => {
  const onUploaded = vi.fn();
  streams(
    snapshot({ state: "synced" }, 1),
    snapshot(UPLOADING, 2),
    snapshot({ state: "solo" }, 3),
    snapshot({ state: "synced" }, 4),
  );

  follow(onUploaded);

  await vi.waitFor(() => {
    expect(queryClient.getQueryData(syncStatusQuery().queryKey)).toEqual(
      snapshot({ state: "synced" }, 4),
    );
  });
  expect(onUploaded).not.toHaveBeenCalled();
});

it("rereads the status and opens the stream once more when it breaks", async () => {
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  host.watchStatus
    .mockRejectedValueOnce(new Error("no host"))
    .mockImplementation((_input, options) =>
      Promise.resolve(hanging(options.signal)),
    );

  follow();

  await vi.waitFor(() => {
    expect(host.watchStatus).toHaveBeenCalledTimes(2);
  });
  expect(invalidate).toHaveBeenCalledWith({
    queryKey: syncStatusQuery().queryKey,
  });
  expect(logged).toHaveBeenCalledWith(expect.any(String), new Error("no host"));
});

it("opens nothing while the host is not connected", () => {
  host.status = "connecting";

  follow();

  expect(host.watchStatus).not.toHaveBeenCalled();
});

it("leaves the stream when it unmounts", async () => {
  let signal: AbortSignal | undefined;
  host.watchStatus.mockImplementation((_input, options) => {
    signal = options.signal;
    return Promise.resolve(hanging(signal));
  });

  const { unmount } = follow();
  await vi.waitFor(() => {
    expect(signal).toBeDefined();
  });

  unmount();

  expect(signal?.aborted).toBe(true);
  expect(host.watchStatus).toHaveBeenCalledOnce();
});

it("reads the status from the host for a reader with no stream yet", async () => {
  host.snapshot = snapshot({ state: "paused", waiting: 3 }, 2);

  const { result } = renderHook(
    () =>
      feed.useSyncStatus((status) =>
        status.state === "paused" ? status.waiting : null,
      ).data,
    { wrapper },
  );

  await vi.waitFor(() => {
    expect(result.current).toBe(3);
  });
});

function heldLists(): readonly (readonly unknown[])[] {
  host.server.mockReturnValue(new Promise(() => undefined));
  const keys: readonly (readonly unknown[])[] = [
    taskListQuery().queryKey,
    commentThreadsQuery("task-1", "plan.md").queryKey,
    openCommentCountsQuery("task-1").queryKey,
    commentAuthorQuery().queryKey,
    unreadCommentsQuery().queryKey,
    serverQuery().queryKey,
  ];
  for (const key of keys) {
    queryClient.setQueryData(key, []);
  }
  return keys;
}

function invalidated(keys: readonly (readonly unknown[])[]): boolean[] {
  return keys.map(
    (key) => queryClient.getQueryState(key)?.isInvalidated ?? false,
  );
}

it("reads the tasks, the comments, their author, the unread comments and the server again each time the host pulled rows", async () => {
  const keys = heldLists();
  streams(snapshot({ state: "synced" }, 4), {
    ...snapshot({ state: "synced" }, 5),
    unsent: { count: 0, waiting: 0, version: 0, trouble: false },
    unsentElsewhere: [],
    live: true,
    restored: null,
    pulled: 1,
  });

  follow();

  await vi.waitFor(() => {
    expect(invalidated(keys)).toEqual([true, true, true, true, true, true]);
  });
});

it("reads the lists again when the stream opens on rows the host pulled, since they may have been read before that pull", async () => {
  const keys = heldLists();
  streams({ ...snapshot({ state: "synced" }, 4), pulled: 3 });

  follow();

  await vi.waitFor(() => {
    expect(invalidated(keys)).toEqual([true, true, true, true, true, true]);
  });
});

it("reads the lists again when the status the page holds already counts a pull, since it may have been read after the lists", async () => {
  const keys = heldLists();
  queryClient.setQueryData(syncStatusQuery().queryKey, {
    ...snapshot({ state: "synced" }, 4),
    unsent: { count: 0, waiting: 0, version: 0, trouble: false },
    unsentElsewhere: [],
    live: true,
    restored: null,
    pulled: 3,
  });
  streams();

  follow();

  await vi.waitFor(() => {
    expect(invalidated(keys)).toEqual([true, true, true, true, true, true]);
  });
});

it("writes the status of a pull only once the task list shown was read again", async () => {
  const read = Promise.withResolvers<never[]>();
  let reads = 0;
  const shown = new QueryObserver(queryClient, {
    queryKey: taskListQuery().queryKey,
    queryFn: () => {
      reads += 1;
      return reads === 1 ? [] : read.promise;
    },
  }).subscribe(() => undefined);
  await vi.waitFor(() => {
    expect(reads).toBe(1);
  });
  streams(snapshot({ state: "syncing" }, 4), {
    ...snapshot({ state: "synced" }, 5),
    unsent: { count: 0, waiting: 0, version: 0, trouble: false },
    unsentElsewhere: [],
    live: true,
    restored: null,
    pulled: 1,
  });

  const { result } = follow();
  await vi.waitFor(() => {
    expect(reads).toBe(2);
  });
  const before = result.current;
  read.resolve([]);

  await vi.waitFor(() => {
    expect(result.current).toBe("synced");
  });
  expect(before).toBe("syncing");
  shown();
});

it("leaves the tasks and comments alone while the host pulled nothing new", async () => {
  const keys = heldLists();
  streams(snapshot({ state: "synced" }, 4), snapshot(UPLOADING, 5));

  const { result } = follow();

  await vi.waitFor(() => {
    expect(result.current).toBe("uploading");
  });
  expect(invalidated(keys)).toEqual([false, false, false, false, false, false]);
});

function pulls(count: number): SyncStatusSnapshot {
  return {
    ...snapshot({ state: "synced" }, 10 + count),
    pulled: count,
  };
}

function shownStatus(): SyncStatusSnapshot | undefined {
  return queryClient.getQueryData(syncStatusQuery().queryKey);
}

describe("with the member list on screen", () => {
  let answers: PromiseWithResolvers<string>[];
  let leavePage: () => void;
  let shownMembers: () => unknown;

  beforeEach(async () => {
    answers = [];
    const page = new QueryObserver(queryClient, {
      ...membersQuery("org-1"),
      retry: false,
    });
    leavePage = page.subscribe(() => undefined);
    shownMembers = () => page.getCurrentResult().data;
    await vi.waitUntil(() => shownMembers() === "no member");
    host.members.mockReset().mockImplementation(() => {
      const answer = Promise.withResolvers<string>();
      answers.push(answer);
      return answer.promise;
    });
  });

  afterEach(() => {
    leavePage();
  });

  it("takes the next pull and reads its comments while the server has not answered for the members", async () => {
    let reads = 0;
    const threads = new QueryObserver(queryClient, {
      queryKey: commentThreadsQuery("task-1", "plan.md").queryKey,
      queryFn: () => {
        reads += 1;
        return Promise.resolve([]);
      },
    });
    const closeThreads = threads.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(reads).toBe(1);
    });
    streams(pulls(1), pulls(2));

    follow();

    await vi.waitFor(() => {
      expect(shownStatus()?.pulled).toBe(2);
    });
    expect(reads).toBe(3);
    expect(shownMembers()).toBe("no member");
    closeThreads();
  });

  it("says offline while the server has not answered for the members", async () => {
    streams(pulls(1), {
      ...pulls(1),
      status: { state: "offline", waiting: 0, lastSyncedAt: null },
      next: 12,
    });

    const { result } = follow();

    await vi.waitFor(() => {
      expect(result.current).toBe("offline");
    });
  });

  it("asks the server for the members one request at a time, and once more for all the pulls that came meanwhile", async () => {
    streams(...Array.from({ length: 50 }, (_, index) => pulls(index + 1)));

    follow();
    await vi.waitFor(() => {
      expect(shownStatus()?.pulled).toBe(50);
    });
    expect(answers).toHaveLength(1);

    answers[0]?.resolve("as of the first pull");
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    answers[1]?.resolve("as of the last pull");

    await vi.waitFor(() => {
      expect(shownMembers()).toBe("as of the last pull");
    });
    expect(answers).toHaveLength(2);
  });

  it("asks for the members again at the pull after one the server refused", async () => {
    const { promise: refused, resolve: pullAgain } =
      Promise.withResolvers<null>();
    host.watchStatus.mockImplementation(async (_input, { signal }) => {
      async function* statuses() {
        yield pulls(1);
        await refused;
        yield* hanging(signal, pulls(2));
      }
      return Promise.resolve(statuses());
    });

    follow();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    answers[0]?.reject(new Error("refused"));
    await vi.waitFor(() => {
      expect(queryClient.isFetching(membersQuery("org-1"))).toBe(0);
    });
    pullAgain(null);

    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
  });

  it("asks nothing more of the server once the member list is left, and reads it again when it is back", async () => {
    streams(pulls(1), pulls(2));

    follow();
    await vi.waitFor(() => {
      expect(shownStatus()?.pulled).toBe(2);
    });
    leavePage();
    answers[0]?.resolve("as of the first pull");

    await vi.waitFor(() => {
      expect(
        queryClient.getQueryState(membersQuery("org-1").queryKey),
      ).toMatchObject({ data: "as of the first pull", isInvalidated: true });
    });
    expect(answers).toHaveLength(1);
  });

  it("asks nothing more of the server once the feed is stopped", async () => {
    streams(pulls(1), pulls(2));

    const { unmount } = follow();
    await vi.waitFor(() => {
      expect(shownStatus()?.pulled).toBe(2);
    });
    unmount();
    answers[0]?.resolve("as of the first pull");

    await vi.waitFor(() => {
      expect(shownMembers()).toBe("as of the first pull");
    });
    await Promise.resolve();
    expect(answers).toHaveLength(1);
  });
});
