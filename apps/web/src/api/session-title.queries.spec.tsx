import type { SessionTitleChange } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useSessionTitleFeed } from "~/api/session-title.queries";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  status: "connected",
  watchTitles:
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
      watchTitles: (input: unknown, options: { signal?: AbortSignal }) =>
        host.watchTitles(input, options),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => host.status,
    onHostConnectionChange: () => () => undefined,
  };
});

const CHANGE: SessionTitleChange = {
  sessionId: "0190a4c0-0000-7000-9000-000000000001",
  title: "Login crash on Safari",
};

let queryClient: QueryClient;

async function* titles(...sent: SessionTitleChange[]) {
  for (const change of sent) {
    yield await Promise.resolve(change);
  }
}

async function* hanging(
  signal: AbortSignal | undefined,
  ...sent: SessionTitleChange[]
) {
  yield* titles(...sent);
  await new Promise((resolve) => {
    signal?.addEventListener("abort", resolve);
  });
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  queryClient = new QueryClient();
  host.status = "connected";
  host.watchTitles.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("rereads the task list for each short title the host announces", async () => {
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  host.watchTitles.mockImplementation((_input, options) =>
    Promise.resolve(hanging(options.signal, CHANGE, CHANGE)),
  );

  renderHook(() => useSessionTitleFeed(), { wrapper });

  await vi.waitFor(() => {
    expect(invalidate).toHaveBeenCalledTimes(2);
  });
  expect(invalidate).toHaveBeenCalledWith({
    queryKey: taskListQuery().queryKey,
  });
  expect(host.watchTitles).toHaveBeenCalledWith(undefined, {
    signal: expect.any(AbortSignal),
  });
});

it("opens the stream once more when it breaks, rereading the task list", async () => {
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  host.watchTitles
    .mockRejectedValueOnce(new Error("no host"))
    .mockImplementation((_input, options) =>
      Promise.resolve(hanging(options.signal, CHANGE)),
    );

  renderHook(() => useSessionTitleFeed(), { wrapper });

  await vi.waitFor(() => {
    expect(invalidate).toHaveBeenCalledTimes(2);
  });
  expect(host.watchTitles).toHaveBeenCalledTimes(2);
});

it("opens nothing while the host is not connected, and leaves the stream when it unmounts", async () => {
  host.status = "connecting";
  const { unmount: leaveWaiting } = renderHook(() => useSessionTitleFeed(), {
    wrapper,
  });
  expect(host.watchTitles).not.toHaveBeenCalled();
  leaveWaiting();

  host.status = "connected";
  let signal: AbortSignal | undefined;
  host.watchTitles.mockImplementation((_input, options) => {
    signal = options.signal;
    return Promise.resolve(hanging(signal));
  });
  const { unmount } = renderHook(() => useSessionTitleFeed(), { wrapper });
  await vi.waitFor(() => {
    expect(signal).toBeDefined();
  });

  unmount();

  expect(signal?.aborted).toBe(true);
});
