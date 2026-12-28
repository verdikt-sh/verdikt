import type { NewerRelease } from "@repo/sdk";
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useNewerRelease } from "~/api/release.queries";

const host = vi.hoisted(() => ({
  newer: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = { release: { newer: () => host.newer() } };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const HOUR_MS = 60 * 60 * 1000;

const FIRST = {
  version: "0.2.0",
  url: "https://example.com/releases/v0.2.0",
  breaking: { changes: [], isComplete: true },
};

const NEXT = {
  version: "0.3.0",
  url: "https://example.com/releases/v0.3.0",
  breaking: { changes: [], isComplete: true },
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  host.newer.mockReset();
  host.newer.mockResolvedValueOnce(FIRST).mockResolvedValue(NEXT);
});

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

async function readOnce(): Promise<{ current: NewerRelease }> {
  const { result } = renderHook(() => useNewerRelease(), { wrapper });
  await vi.waitFor(() => {
    expect(result.current).toEqual(FIRST);
  });
  return result;
}

function comeToTheFrontAfter(hours: number): void {
  vi.advanceTimersByTime(hours * HOUR_MS);
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
}

it("asks the host nothing more when the window comes to the front within a day", async () => {
  const result = await readOnce();

  comeToTheFrontAfter(23);
  await act(() => Promise.resolve());

  expect([host.newer.mock.calls.length, result.current]).toEqual([1, FIRST]);
});

it("asks the host again when the window comes to the front a day later, and shows the release it names", async () => {
  const result = await readOnce();

  comeToTheFrontAfter(24);

  await vi.waitFor(() => {
    expect(result.current).toEqual(NEXT);
  });
});
