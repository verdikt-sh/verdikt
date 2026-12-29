import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useHostFeed } from "~/hooks/use-host-feed";

const host = vi.hoisted(() => ({
  status: "connected",
  listeners: new Set<() => void>(),
}));

vi.mock("~/lib/host", () => ({
  hostConnectionStatus: () => host.status,
  onHostConnectionChange: (listener: () => void) => {
    host.listeners.add(listener);
    return () => host.listeners.delete(listener);
  },
}));

const REREADS = ["titles"];

let queryClient: QueryClient;
let opened: AbortSignal[];

function follow(signal: AbortSignal): Promise<void> {
  opened.push(signal);
  return new Promise((resolve) => {
    signal.addEventListener("abort", () => resolve());
  });
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function renderFeed(followed = follow) {
  return renderHook(
    () =>
      useHostFeed({
        name: "session titles",
        follow: (signal) => followed(signal),
        rereads: [...REREADS],
      }),
    { wrapper },
  );
}

function connectionBecomes(status: string): void {
  act(() => {
    host.status = status;
    for (const listener of host.listeners) {
      listener();
    }
  });
}

function streams(): string[] {
  return opened.map(({ aborted }) => (aborted ? "left" : "open"));
}

beforeEach(() => {
  queryClient = new QueryClient();
  opened = [];
  host.status = "connected";
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("waits for the host to connect, then opens one stream", () => {
  host.status = "connecting";
  renderFeed();
  expect(streams()).toEqual([]);

  connectionBecomes("connected");

  expect(streams()).toEqual(["open"]);
});

it("leaves the stream when the host disconnects, and opens another when it connects again", () => {
  renderFeed();

  connectionBecomes("reconnecting");
  expect(streams()).toEqual(["left"]);

  connectionBecomes("connected");
  expect(streams()).toEqual(["left", "open"]);
});

it("leaves the stream when it unmounts, without rereading", async () => {
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const { unmount } = renderFeed();

  unmount();
  await Promise.resolve();

  expect(streams()).toEqual(["left"]);
  expect(invalidate).not.toHaveBeenCalled();
});

it("keeps the same stream when it renders again with a new follow and a new key", () => {
  const { rerender } = renderFeed();

  rerender();
  rerender();

  expect(streams()).toEqual(["open"]);
});

it("rereads what the feed names and opens it once more when the stream breaks", async () => {
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const breaksOnce = vi
    .fn(follow)
    .mockRejectedValueOnce(new Error("the stream broke"));

  renderFeed(breaksOnce);

  await vi.waitFor(() => {
    expect(streams()).toEqual(["open"]);
  });
  expect(breaksOnce).toHaveBeenCalledTimes(2);
  expect(invalidate.mock.calls).toEqual([[{ queryKey: REREADS }]]);
});
