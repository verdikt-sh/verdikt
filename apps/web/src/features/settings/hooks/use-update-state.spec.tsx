import type { PublishedRelease } from "@repo/sdk";
import type { UpdateBlock } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { useUpdateState } from "~/features/settings/hooks/use-update-state";

const host = vi.hoisted(() => ({
  newer: null as PublishedRelease | null,
  ready: null as string | null,
  blocked: null as UpdateBlock | null,
  requestUpdate: vi.fn<(version: string) => void>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost(
    { release: { newer: () => Promise.resolve(host.newer) } },
    {
      hostAvailable: true,
      requestUpdate: host.requestUpdate,
      updateReady: () => host.ready,
      updateBlocked: () => host.blocked,
    },
  );
});

const RELEASE = {
  version: "0.5.0",
  url: "https://github.com/verdikt-sh/verdikt/releases/tag/v0.5.0",
  breaking: { changes: [], isComplete: true },
};

function renderUpdateState() {
  const queryClient = new QueryClient();
  return renderHook(() => useUpdateState(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

beforeEach(() => {
  host.newer = RELEASE;
  host.ready = null;
  host.blocked = null;
  host.requestUpdate.mockReset();
});

it("says the newer release downloads while nothing blocks the update, and asks for it", async () => {
  const { result } = renderUpdateState();

  await waitFor(() => {
    expect(result.current).toEqual({ status: "downloading", ...RELEASE });
  });
  expect(host.requestUpdate).toHaveBeenCalledWith("0.5.0");
});

it.each([
  ["notice-only", "newer"],
  ["outside-applications", "outside-applications"],
] as const)("says %s blocks lead to %s", async (block, status) => {
  host.blocked = block;
  const { result } = renderUpdateState();

  await waitFor(() => {
    expect(result.current).toEqual({ status, ...RELEASE });
  });
});

it("says the newer release is ready once downloaded", async () => {
  host.ready = "0.5.0";
  const { result } = renderUpdateState();

  await waitFor(() => {
    expect(result.current).toEqual({ status: "ready", ...RELEASE });
  });
});

it("says Verdikt looks once a day before any check by hand", async () => {
  host.newer = null;
  const { result } = renderUpdateState();

  await waitFor(() => {
    expect(result.current).toEqual({ status: "idle" });
  });
});
