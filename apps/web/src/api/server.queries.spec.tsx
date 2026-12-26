import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useServer } from "~/api/server.queries";
import { invalidateServerState } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  server: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  return {
    orpc: createTanstackQueryUtils({
      server: { get: () => host.server() },
    } as never),
  };
});

beforeEach(() => {
  host.server.mockReset();
  host.server.mockResolvedValue({ connections: [], shown: null });
});

async function onAnOpenScreen() {
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useServer(), { wrapper });
  await vi.waitFor(() => {
    expect(result.current.data).toBeDefined();
  });
  expect(host.server).toHaveBeenCalledTimes(1);
  return { queryClient, wrapper };
}

it("shows the server the app already read, and asks the host nothing more", async () => {
  const { wrapper } = await onAnOpenScreen();

  const { result } = renderHook(() => useServer(), { wrapper });
  await act(() => Promise.resolve());

  expect(result.current.data).toEqual({ connections: [], shown: null });
  expect(host.server).toHaveBeenCalledTimes(1);
});

it("reads the server again when its state changes", async () => {
  const { queryClient } = await onAnOpenScreen();

  await act(() => invalidateServerState(queryClient));

  expect(host.server).toHaveBeenCalledTimes(2);
});
