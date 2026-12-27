import { QueryClient } from "@tanstack/react-query";
import {
  afterEach,
  beforeEach,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";

import { followAgainOnce } from "~/lib/follow-again-once";
import { taskListQuery } from "~/lib/host-queries";

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  return {
    orpc: createTanstackQueryUtils({
      task: {
        list: () =>
          Promise.resolve({
            tasks: [],
            flowConversations: [],
            toolConversations: [],
          }),
      },
    } as never),
  };
});

let queryClient: QueryClient;
let invalidate: MockInstance<QueryClient["invalidateQueries"]>;
let logged: MockInstance<typeof console.error>;

beforeEach(() => {
  queryClient = new QueryClient();
  invalidate = vi.spyOn(queryClient, "invalidateQueries");
  logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("opens the feed twice at most, rereads what it names each time it ends or breaks, and logs each break and the stop", async () => {
  const broke = new Error("the stream broke");
  const follow = vi
    .fn<(signal: AbortSignal) => Promise<void>>()
    .mockRejectedValueOnce(broke)
    .mockResolvedValueOnce(undefined);
  const stop = new AbortController();

  await followAgainOnce(queryClient, {
    name: "session titles",
    signal: stop.signal,
    follow,
    rereads: taskListQuery().queryKey,
  });

  expect(follow).toHaveBeenCalledTimes(2);
  expect(follow).toHaveBeenCalledWith(stop.signal);
  expect(invalidate).toHaveBeenCalledTimes(2);
  expect(invalidate).toHaveBeenCalledWith({
    queryKey: taskListQuery().queryKey,
  });
  expect(logged.mock.calls).toEqual([
    ["Verdikt lost the session titles.", broke],
    ["Verdikt stopped following the session titles until it connects again."],
  ]);
});

it("stops at once, without rereading or logging, once the page left the feed", async () => {
  const stop = new AbortController();
  const follow = vi.fn((signal: AbortSignal) => {
    stop.abort();
    return Promise.reject(signal.reason);
  });

  await followAgainOnce(queryClient, {
    name: "session titles",
    signal: stop.signal,
    follow,
    rereads: taskListQuery().queryKey,
  });

  expect(follow).toHaveBeenCalledOnce();
  expect(invalidate).not.toHaveBeenCalled();
  expect(logged).not.toHaveBeenCalled();
});
