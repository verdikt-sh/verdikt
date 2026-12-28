import type { SessionStatusChanges } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import {
  afterEach,
  beforeEach,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";

import type * as Feed from "~/api/session-status.queries";
import type * as SessionStatuses from "~/hooks/use-session-statuses";
import { taskListQuery } from "~/lib/host-queries";

let feed: typeof Feed;
let hooks: typeof SessionStatuses;
let logged: MockInstance<typeof console.error>;

const host = vi.hoisted(() => ({
  status: "connected",
  statusListeners: new Set<() => void>(),
  watchStatuses:
    vi.fn<
      (input: unknown, options: { signal?: AbortSignal }) => Promise<unknown>
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: {
      list: () =>
        Promise.resolve({
          tasks: [],
          flowConversations: [],
          toolConversations: [],
        }),
    },
    session: {
      watchStatuses: (input: unknown, options: { signal?: AbortSignal }) =>
        host.watchStatuses(input, options),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => host.status,
    onHostConnectionChange: (listener: () => void) => {
      host.statusListeners.add(listener);
      return () => host.statusListeners.delete(listener);
    },
  };
});

const ONE = "0190a4c0-0000-7000-9000-000000000001";
const TWO = "0190a4c0-0000-7000-9000-000000000002";

let queryClient: QueryClient;

async function* batches(...sent: SessionStatusChanges[]) {
  for (const batch of sent) {
    yield await Promise.resolve(batch);
  }
}

async function* broken(...sent: SessionStatusChanges[]) {
  yield* batches(...sent);
  throw new Error("the stream broke");
}

async function* hanging(
  signal: AbortSignal | undefined,
  ...sent: SessionStatusChanges[]
) {
  yield* batches(...sent);
  await new Promise((resolve) => {
    signal?.addEventListener("abort", resolve);
  });
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function follow() {
  return renderHook(
    () => {
      feed.useSessionStatusFeed();
      return {
        one: hooks.useSessionStatus({
          id: ONE,
          status: "idle",
          markedUnread: false,
        }),
        two: hooks.useSessionStatus({
          id: TWO,
          status: "idle",
          markedUnread: false,
        }),
        epoch: hooks.readSessionStatusEpoch(),
      };
    },
    { wrapper },
  );
}

function setConnection(status: string): void {
  host.status = status;
  act(() => {
    for (const listener of host.statusListeners) listener();
  });
}

beforeEach(async () => {
  vi.resetModules();
  feed = await import("~/api/session-status.queries");
  hooks = await import("~/hooks/use-session-statuses");
  queryClient = new QueryClient();
  host.status = "connected";
  host.watchStatuses.mockReset();
  logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("replaces the statuses with the first batch, then applies the next ones", async () => {
  host.watchStatuses.mockResolvedValue(
    batches(
      {
        changes: [
          {
            sessionId: ONE,
            status: "working",
            markedUnread: false,
            silent: false,
          },
        ],
      },
      {
        changes: [
          {
            sessionId: ONE,
            status: "unread",
            markedUnread: false,
            silent: false,
          },
        ],
      },
    ),
  );

  const { replace } = renderHook(() => hooks.useSessionStatusActions()).result
    .current;
  act(() => {
    replace([
      { sessionId: TWO, status: "failed", markedUnread: false, silent: false },
    ]);
  });
  const { result } = follow();
  const before = result.current.epoch;

  await vi.waitFor(() => {
    expect(result.current.one).toBe("unread");
  });
  expect(result.current.two).toBe("idle");
  expect(result.current.epoch).toBe(before + 1);
  expect(host.watchStatuses).toHaveBeenCalledWith(undefined, {
    signal: expect.any(AbortSignal),
  });
});

it("rereads the task list and opens the stream once more when it breaks, logging each break and the stop, then waits for the host to come back", async () => {
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const unreachable = new Error("no host");
  host.watchStatuses
    .mockResolvedValueOnce(broken({ changes: [] }))
    .mockRejectedValueOnce(unreachable)
    .mockImplementation((_input, options) =>
      Promise.resolve(
        hanging(options.signal, {
          changes: [
            {
              sessionId: ONE,
              status: "needs-input",
              markedUnread: false,
              silent: false,
            },
          ],
        }),
      ),
    );

  const { result } = follow();

  await vi.waitFor(() => {
    expect(invalidate).toHaveBeenCalledTimes(2);
  });
  expect(invalidate).toHaveBeenCalledWith({
    queryKey: taskListQuery().queryKey,
  });
  expect(host.watchStatuses).toHaveBeenCalledTimes(2);
  expect(result.current.one).toBe("idle");
  await vi.waitFor(() => {
    expect(logged).toHaveBeenCalledTimes(3);
  });
  expect(logged.mock.calls[0]).toEqual([
    expect.any(String),
    new Error("the stream broke"),
  ]);
  expect(logged.mock.calls[1]).toEqual([expect.any(String), unreachable]);
  expect(logged.mock.calls[2]).toEqual([expect.any(String)]);

  setConnection("reconnecting");
  setConnection("connected");

  await vi.waitFor(() => {
    expect(result.current.one).toBe("needs-input");
  });
  expect(host.watchStatuses).toHaveBeenCalledTimes(3);
});

it("opens nothing while the host is not connected", () => {
  host.status = "connecting";

  follow();

  expect(host.watchStatuses).not.toHaveBeenCalled();
});

it("leaves the stream when it unmounts, without rereading the task list", async () => {
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  let signal: AbortSignal | undefined;
  host.watchStatuses.mockImplementation((_input, options) => {
    signal = options.signal;
    return Promise.resolve(hanging(signal, { changes: [] }));
  });

  const { unmount } = follow();
  await vi.waitFor(() => {
    expect(signal).toBeDefined();
  });

  unmount();

  expect(signal?.aborted).toBe(true);
  await Promise.resolve();
  expect(invalidate).not.toHaveBeenCalled();
  expect(host.watchStatuses).toHaveBeenCalledOnce();
  expect(logged).not.toHaveBeenCalled();
});
